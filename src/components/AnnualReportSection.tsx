import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalendarRange, FileText } from 'lucide-react';
import { AnnualMonthPoint, AppStorageState } from '../types/fleet';
import {
  computeAnnualReport,
  DEFAULT_SETTINGS,
  fmtRo,
  getAvailableGitsYears,
  isDeptIncludedInCharts,
  isNonOperationalDept,
  normalizeDeptName,
} from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { useChartMinKm } from '../hooks/useChartMinKm';
import { ChartMinKmControl } from './ChartMinKmControl';

interface AnnualReportSectionProps {
  state: AppStorageState;
  comunitateMinDays: number;
  disableComunitateDurationRule?: boolean;
  tonnageCoeff?: number;
  departments?: string[];
  externalDeptFilter?: string;
  include2025?: boolean;
  onToggleInclude2025?: (next: boolean) => void;
  periodLabel?: string;
  chartDepts?: Record<string, boolean>;
  onToggleDeptInCharts?: (dept: string, included: boolean) => void;
}

const DEPT_COLOR_MAP: Record<string, { stroke: string; text: string }> = {
  EXTERN: { stroke: '#0284c7', text: 'text-sky-700' },
  INTERN: { stroke: '#d97706', text: 'text-amber-700' },
  COMUNITATE: { stroke: '#059669', text: 'text-emerald-700' },
};

const CUSTOM_PALETTE = [
  { stroke: '#7c3aed', text: 'text-violet-700' },
  { stroke: '#0d9488', text: 'text-teal-700' },
  { stroke: '#db2777', text: 'text-pink-700' },
  { stroke: '#4f46e5', text: 'text-indigo-700' },
  { stroke: '#ea580c', text: 'text-orange-700' },
];

function getDeptStyle(dept: string, index: number) {
  if (DEPT_COLOR_MAP[dept]) return DEPT_COLOR_MAP[dept];
  return CUSTOM_PALETTE[index % CUSTOM_PALETTE.length];
}

const CumulativeTooltip: React.FC<{
  active?: boolean;
  payload?: { payload?: AnnualMonthPoint }[];
  departments: string[];
}> = ({ active, payload, departments }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const hasVolvo = (pt.cumVolvoKmTotal ?? 0) > 0 || pt.cumVolvoAvgGolTotal != null;

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-3.5 shadow-xl text-xs space-y-1.5 min-w-[255px]">
      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
        {pt.label} (Cumulativ An)
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">KM cumulați Foi Parcurs:</span>
        <span className="font-mono-num font-bold text-slate-900">
          {pt.cumKmTotal.toLocaleString('ro-RO')} km
        </span>
      </div>
      {hasVolvo && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-orange-700">KM cumulați Telematică:</span>
          <span className="font-mono-num font-bold text-orange-700">
            {(pt.cumVolvoKmTotal ?? 0).toLocaleString('ro-RO')} km
          </span>
        </div>
      )}
      {departments.map((d, idx) => {
        const kmVal = pt.cumKmByDept?.[d] ?? 0;
        const vKmVal = pt.cumVolvoKmByDept?.[d] ?? 0;
        const style = getDeptStyle(d, idx);
        return (
          <div key={d} className="flex items-center justify-between gap-3">
            <span className={style.text}>{d} cumulat:</span>
            <span className="font-mono-num font-semibold text-slate-900">
              {kmVal.toLocaleString('ro-RO')}
              {vKmVal > 0 ? ` · T ${vKmVal.toLocaleString('ro-RO')}` : ''} km
            </span>
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1">
        <span className="text-slate-600">Litri cumulați Foi Parcurs:</span>
        <span className="font-mono-num font-semibold text-slate-800">
          {pt.cumLitriTotal.toLocaleString('ro-RO')} L
        </span>
      </div>
      {hasVolvo && (pt.cumVolvoLitriTotal ?? 0) > 0 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-orange-700">Litri cumulați Telematică:</span>
          <span className="font-mono-num font-semibold text-orange-700">
            {(pt.cumVolvoLitriTotal ?? 0).toLocaleString('ro-RO')} L
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">Medie Gol Foi Parcurs:</span>
        <span className="font-mono-num font-bold text-slate-900">
          {pt.cumAvgGolTotal != null ? `${fmtRo(pt.cumAvgGolTotal, 2)} L/100` : '—'}
        </span>
      </div>
      {hasVolvo && pt.cumVolvoAvgGolTotal != null && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-orange-700">Medie Gol Telematică:</span>
          <span className="font-mono-num font-bold text-orange-700">
            {fmtRo(pt.cumVolvoAvgGolTotal, 2)} L/100
          </span>
        </div>
      )}
    </div>
  );
};

export const AnnualReportSection: React.FC<AnnualReportSectionProps> = ({
  state,
  comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  departments: propDepartments,
  externalDeptFilter,
  include2025: propInclude2025,
  onToggleInclude2025,
  periodLabel,
  chartDepts,
  onToggleDeptInCharts,
}) => {
  const availableYears = useMemo(
    () =>
      getAvailableGitsYears(state.gits, state.volvo, {
        state,
        comunitateMinDays,
        disableComunitateDurationRule,
      }),
    [state, comunitateMinDays, disableComunitateDurationRule]
  );
  const non2025Years = useMemo(
    () => availableYears.filter((y) => y !== 2025),
    [availableYears]
  );
  const has2025 = availableYears.includes(2025);
  const currentCalendarYear = new Date().getFullYear();
  const [localInclude2025, setLocalInclude2025] = useState(false);
  const include2025 = propInclude2025 ?? localInclude2025;
  const handleToggle2025 = (next: boolean) => {
    if (onToggleInclude2025) onToggleInclude2025(next);
    else setLocalInclude2025(next);
  };

  const defaultPreferredYear = useMemo(() => {
    if (non2025Years.includes(currentCalendarYear)) return currentCalendarYear;
    if (non2025Years.length > 0) return non2025Years[0];
    return availableYears[0] || currentCalendarYear;
  }, [non2025Years, availableYears, currentCalendarYear]);

  const [selectedYear, setSelectedYear] = useState<number>(defaultPreferredYear);
  const [deptFilter, setDeptFilter] = useState<string>(externalDeptFilter || 'ALL');
  const [exportingKey, setExportingKey] = useState<
    'full' | 'chart1' | 'chart2' | 'chart3' | 'chart4' | null
  >(null);
  const [monthlyMetric, setMonthlyMetric] = useState<'gol' | 'km'>('gol');
  const [annualMetric, setAnnualMetric] = useState<'gol' | 'km'>('gol');
  const sectionRef = useRef<HTMLElement>(null);
  const chart1Ref = useRef<HTMLDivElement>(null);
  const chart2Ref = useRef<HTMLDivElement>(null);
  const chart3Ref = useRef<HTMLDivElement>(null);
  const chart4Ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (externalDeptFilter) {
      setDeptFilter(externalDeptFilter);
    }
  }, [externalDeptFilter]);

  useEffect(() => {
    if (availableYears.length === 0) return;
    if (!availableYears.includes(selectedYear)) {
      setSelectedYear(defaultPreferredYear);
    } else if (selectedYear === 2025 && !include2025 && non2025Years.length > 0) {
      setSelectedYear(defaultPreferredYear);
    }
  }, [availableYears, selectedYear, defaultPreferredYear, include2025, non2025Years.length]);

  const report = useMemo(
    () =>
      computeAnnualReport(
        state,
        selectedYear,
        comunitateMinDays,
        tonnageCoeff,
        disableComunitateDurationRule
      ),
    [state, selectedYear, comunitateMinDays, tonnageCoeff, disableComunitateDurationRule]
  );

  const minKmCtrl = useChartMinKm(Math.max(1, report.months.length));
  const perMonthMinKm = Math.round(minKmCtrl.value / Math.max(1, minKmCtrl.monthCount));

  const visibleReportMonths = useMemo(
    () =>
      report.months.filter(
        (m) => Math.max(m.kmTotal, m.volvoKmTotal ?? 0) >= perMonthMinKm
      ),
    [report.months, perMonthMinKm]
  );

  const hasVolvoMonthlyAnnual = useMemo(
    () =>
      (report.volvoTotalKm ?? 0) > 0 ||
      visibleReportMonths.some(
        (m) => (m.volvoKmTotal ?? 0) > 0 || m.volvoAvgGolMonth != null
      ),
    [report.volvoTotalKm, visibleReportMonths]
  );

  const allToggleableDepts = useMemo(() => {
    const set = new Set<string>(['EXTERN', 'INTERN', 'COMUNITATE']);
    if (propDepartments) {
      for (const d of propDepartments) {
        const clean = normalizeDeptName(d);
        if (clean && !isNonOperationalDept(clean)) set.add(clean);
      }
    }
    for (const d of report.departments) {
      const clean = normalizeDeptName(d);
      if (clean && !isNonOperationalDept(clean)) set.add(clean);
    }
    return Array.from(set);
  }, [propDepartments, report.departments]);

  const visibleDepartments = useMemo(() => {
    const base = (propDepartments && propDepartments.length > 0
      ? propDepartments
      : report.departments
    ).filter((d) => !isNonOperationalDept(d));
    const operationalReportDepts = report.departments.filter((d) => !isNonOperationalDept(d));
    if (deptFilter !== 'ALL') {
      if (operationalReportDepts.includes(deptFilter)) return [deptFilter];
      return base.includes(deptFilter) ? [deptFilter] : operationalReportDepts;
    }
    return operationalReportDepts.filter((d) => isDeptIncludedInCharts(d, chartDepts));
  }, [propDepartments, report.departments, deptFilter, chartDepts]);

  const yearlyComparison = useMemo(() => {
    const yearsToCompare =
      non2025Years.length > 0 && !include2025 && selectedYear !== 2025
        ? non2025Years
        : availableYears;
    const ascYears = [...yearsToCompare].sort((a, b) => a - b);
    const allDeptsSet = new Set<string>();
    const rows = ascYears
      .map((y) => {
        const rep = computeAnnualReport(
          state,
          y,
          comunitateMinDays,
          tonnageCoeff,
          disableComunitateDurationRule
        );
        const yearPerMonthMin = Math.round(
          (minKmCtrl.value / Math.max(1, minKmCtrl.monthCount)) * Math.max(1, rep.months.length)
        );
        if (Math.max(rep.totalKm, rep.volvoTotalKm ?? 0) < yearPerMonthMin && ascYears.length > 1) {
          return null;
        }
        const golByDept: Record<string, number | null> = {};
        const kmByDept: Record<string, number> = {};
        const volvoGolByDept: Record<string, number | null> = {};
        const volvoKmByDept: Record<string, number> = {};
        for (const d of rep.departments) {
          allDeptsSet.add(d);
          const m = rep.byDept[d];
          golByDept[d] =
            m?.avgGol != null && Number.isFinite(m.avgGol)
              ? Math.round(m.avgGol * 100) / 100
              : null;
          kmByDept[d] = m?.km ?? 0;
          volvoGolByDept[d] =
            m?.volvoAvgGol != null && Number.isFinite(m.volvoAvgGol)
              ? Math.round(m.volvoAvgGol * 100) / 100
              : null;
          volvoKmByDept[d] = m?.volvoKm ?? 0;
        }
        return {
          year: String(y),
          golByDept,
          kmByDept,
          volvoGolByDept,
          volvoKmByDept,
          totalKm: rep.totalKm,
          volvoTotalKm: rep.volvoTotalKm ?? 0,
          avgGol:
            rep.avgGol != null && Number.isFinite(rep.avgGol)
              ? Math.round(rep.avgGol * 100) / 100
              : null,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    return {
      rows,
      departments: Array.from(allDeptsSet),
      hasVolvo: rows.some((r) => r.volvoTotalKm > 0),
    };
  }, [
    state,
    availableYears,
    non2025Years,
    include2025,
    selectedYear,
    comunitateMinDays,
    tonnageCoeff,
    minKmCtrl.value,
    minKmCtrl.monthCount,
  ]);

  if (availableYears.length === 0 || report.months.length === 0) {
    return null;
  }

  const ext = report.byDept.EXTERN;
  const intl = report.byDept.INTERN;

  const internVsExternDiff =
    intl?.avgGol != null && ext?.avgGol != null ? intl.avgGol - ext.avgGol : null;

  const handleExport = async (
    key: 'full' | 'chart1' | 'chart2' | 'chart3' | 'chart4',
    el: HTMLElement | null,
    title: string,
    filename: string
  ) => {
    if (!el || exportingKey) return;
    setExportingKey(key);
    try {
      await exportSingleElementToPdf({
        element: el,
        title,
        subtitle: `Anul ${report.year} · ${report.months.length} luni · ${report.totalTrips.toLocaleString('ro-RO')} curse Foi Parcurs`,
        filename,
      });
    } finally {
      setExportingKey(null);
    }
  };

  return (
    <section
      ref={sectionRef}
      data-pdf-block="true"
      className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
    >
      {/* Header */}
      <div className="border-b border-slate-100 px-4 py-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-700 shrink-0">
            <CalendarRange className="h-4 w-4" />
          </span>
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              {periodLabel
                ? `Raport (${periodLabel})`
                : `Raport Anual ${report.year}`}
            </h3>
            <p className="text-[11px] text-slate-500">
              {report.months.length}{' '}
              {report.months.length === 1 ? 'lună' : 'luni'} · {report.totalTrips.toLocaleString('ro-RO')} curse Foi Parcurs · Comunitate &gt; {comunitateMinDays} zile
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {internVsExternDiff != null && deptFilter === 'ALL' && (
            <span className="text-[11px] font-mono-num text-slate-600 hidden xl:inline">
              Intern vs. Extern Gol:{' '}
              <span
                className={`font-semibold ${
                  internVsExternDiff > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {internVsExternDiff > 0 ? `+${fmtRo(internVsExternDiff, 2)}` : fmtRo(internVsExternDiff, 2)} L/100
              </span>
            </span>
          )}

          <div
            data-pdf-hide="true"
            className="inline-flex flex-wrap items-center rounded-xl border border-slate-200/90 bg-slate-100/80 p-0.5 text-[11px]"
            role="group"
            aria-label="Filtru departament Raport Anual"
          >
            {[
              'ALL',
              ...(propDepartments && propDepartments.length > 0
                ? propDepartments
                : report.departments
              ).filter((d) => !isNonOperationalDept(d)),
            ].map((d) => {
              const active = deptFilter === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDeptFilter(d)}
                  className={`rounded-lg px-2 py-1 font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d === 'ALL' ? 'Toate' : d}
                </button>
              );
            })}
          </div>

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

          {has2025 && non2025Years.length > 0 && (
            <label
              data-pdf-hide="true"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={include2025}
                onChange={(e) => handleToggle2025(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
              />
              <span className="whitespace-nowrap">Include 2025</span>
            </label>
          )}

          <select
            value={selectedYear}
            onChange={(e) => {
              const y = Number(e.target.value);
              setSelectedYear(y);
              if (y === 2025 && !include2025) handleToggle2025(true);
            }}
            aria-label="Selectează anul pentru Raport Anual"
            className="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-1.5 text-xs font-mono-num font-semibold text-slate-900 transition-colors focus:border-emerald-600 focus:bg-white focus:outline-none"
          >
            {(include2025 || non2025Years.length === 0 ? availableYears : non2025Years).map((y) => (
              <option key={y} value={y}>
                Anul {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-pdf-hide="true"
            onClick={() =>
              void handleExport(
                'full',
                sectionRef.current,
                `Raport Anual ${report.year} — ${deptFilter === 'ALL' ? 'Comparatie Flote' : deptFilter}`,
                `Raport_Anual_${report.year}_${deptFilter}.pdf`
              )
            }
            disabled={exportingKey !== null}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingKey === 'full' ? '...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {onToggleDeptInCharts && allToggleableDepts.length > 0 && (
        <div
          data-pdf-hide="true"
          className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 flex flex-wrap items-center gap-1.5 text-[11px]"
        >
          <span className="font-semibold text-slate-600 mr-1">Grupuri pe grafice:</span>
          {allToggleableDepts.map((d) => {
            const included = isDeptIncludedInCharts(d, chartDepts);
            return (
              <label
                key={d}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
                  included
                    ? 'border-emerald-200 bg-white text-slate-900 font-semibold shadow-2xs'
                    : 'border-slate-200 bg-slate-100/70 text-slate-500'
                }`}
              >
                <input
                  type="checkbox"
                  checked={included}
                  onChange={(e) => onToggleDeptInCharts(d, e.target.checked)}
                  className="h-3 w-3 rounded border-slate-300 accent-emerald-700"
                />
                <span>{d}</span>
                <span className={`text-[10px] ${included ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {included ? 'Inclus' : 'Exclus'}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {/* Annual Fleet Comparison Strip */}
      <div className="grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4 divide-slate-100 border-b border-slate-100 bg-slate-50/40">
        <div className="min-w-0 p-4 space-y-1">
          <div className="text-[11px] font-semibold text-slate-500 whitespace-nowrap truncate">
            Total Flotă ({periodLabel || report.year})
          </div>
          <div className="font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
            {report.totalKm.toLocaleString('ro-RO')}{' '}
            <span className="text-xs font-normal text-slate-500">km</span>
          </div>
          <div className="text-[11px] font-mono-num text-slate-600 whitespace-nowrap truncate tabular-nums">
            {report.totalLitri.toLocaleString('ro-RO')} L · {report.truckCount} cam ·{' '}
            {report.driverCount} șof
          </div>
          <div className="text-[11px] font-mono-num text-slate-700 whitespace-nowrap truncate tabular-nums">
            Foi Parcurs Plin {fmtRo(report.avgPlin, 2)} / Gol{' '}
            <span className="font-bold text-slate-900">{fmtRo(report.avgGol, 2)}</span>
          </div>
          {hasVolvoMonthlyAnnual && (
            <div className="text-[11px] font-mono-num text-orange-700 whitespace-nowrap truncate tabular-nums">
              Telematică {(report.volvoTotalKm ?? 0).toLocaleString('ro-RO')} km · Gol{' '}
              <span className="font-bold">{fmtRo(report.volvoAvgGol, 2)}</span>
            </div>
          )}
        </div>

        {visibleDepartments.map((d, idx) => {
          const data = report.byDept[d];
          if (!data) return null;
          const style = getDeptStyle(d, idx);
          return (
            <div key={d} className="min-w-0 p-4 space-y-1 border-t lg:border-t-0 border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-bold whitespace-nowrap truncate ${style.text}`}>
                  {d === 'COMUNITATE' ? 'COMUNITATE' : `Flotă ${d}`}
                </span>
                <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                  {report.totalKm > 0
                    ? `${fmtRo((data.km / report.totalKm) * 100, 1)}% km`
                    : '0%'}
                </span>
              </div>
              <div className="font-mono-num text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                {data.km.toLocaleString('ro-RO')}{' '}
                <span className="text-xs font-normal text-slate-500">km</span>
              </div>
              <div className="text-[11px] font-mono-num text-slate-600 whitespace-nowrap truncate tabular-nums">
                {data.litri.toLocaleString('ro-RO')} L · {data.truckCount} cam ·{' '}
                {data.driverCount} șof
              </div>
              <div className="text-[11px] font-mono-num text-slate-700 whitespace-nowrap truncate tabular-nums">
                Foi Parcurs Gol <span className="font-bold text-slate-900">{fmtRo(data.avgGol, 2)}</span> · Plin{' '}
                {fmtRo(data.avgPlin, 2)}
                {data.diffFromNorm != null && (
                  <span
                    className={`ml-1.5 font-semibold ${
                      data.diffFromNorm <= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    ({data.diffFromNorm > 0 ? `+${fmtRo(data.diffFromNorm, 2)}` : fmtRo(data.diffFromNorm, 2)} vs norm.)
                  </span>
                )}
              </div>
              {hasVolvoMonthlyAnnual && (data.volvoKm ?? 0) > 0 && (
                <div className="text-[11px] font-mono-num text-orange-700 whitespace-nowrap truncate tabular-nums">
                  Telematică {(data.volvoKm ?? 0).toLocaleString('ro-RO')} km · Gol{' '}
                  <span className="font-bold">{fmtRo(data.volvoAvgGol, 2)}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Dual Recharts Annual Cumulative Trend Section */}
      <div className="p-4 grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Chart 1: Cumulative Annual Kilometers by Fleet + Cumulative Gol Avg */}
        <div ref={chart1Ref} className="rounded-lg bg-white">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-900">
                Cumulat Anual — KM &amp; Consum Gol
              </h4>
              <p className="text-[11px] text-slate-500">
                KM pe flote (stânga) · consum mediu Gol cumulat (dreapta)
              </p>
            </div>
            <button
              type="button"
              data-pdf-hide="true"
              onClick={() =>
                void handleExport(
                  'chart1',
                  chart1Ref.current,
                  `Trend Cumulativ Anual ${report.year} — Kilometraj & Consum Gol`,
                  `Raport_Anual_${report.year}_Trend_KM.pdf`
                )
              }
              disabled={exportingKey !== null}
              title="Exportă acest grafic ca PDF"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
            >
              <FileText className="h-3 w-3 text-red-700" />
              <span>{exportingKey === 'chart1' ? '...' : 'PDF'}</span>
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={visibleReportMonths}
                margin={{ top: 8, right: 12, left: 0, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  yAxisId="km"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v: number) =>
                    v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                  }
                />
                <YAxis
                  yAxisId="cons"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#334155' }}
                  tickLine={false}
                  axisLine={false}
                  domain={[
                    (dataMin: number) => Math.max(0, Math.floor(dataMin - 2)),
                    (dataMax: number) => Math.ceil(dataMax + 2),
                  ]}
                  tickFormatter={(v: number) => `${v} L`}
                />
                <Tooltip content={<CumulativeTooltip departments={visibleDepartments} />} />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                {visibleDepartments.map((d, idx) => {
                  const style = getDeptStyle(d, idx);
                  if (visibleReportMonths.length === 1) {
                    return (
                      <Bar
                        key={d}
                        yAxisId="km"
                        dataKey={`cumKmByDept.${d}`}
                        name={`KM Cumulat ${d}`}
                        stackId="km"
                        fill={style.stroke}
                        fillOpacity={0.75}
                        barSize={44}
                        isAnimationActive={false}
                      />
                    );
                  }
                  return (
                    <Area
                      key={d}
                      yAxisId="km"
                      type="monotone"
                      dataKey={`cumKmByDept.${d}`}
                      name={`KM Cumulat ${d}`}
                      stackId="km"
                      stroke={style.stroke}
                      fill={style.stroke}
                      fillOpacity={0.22}
                      isAnimationActive={false}
                    />
                  );
                })}
                <Line
                  yAxisId="cons"
                  type="monotone"
                  dataKey={
                    deptFilter !== 'ALL' && visibleDepartments.length === 1
                      ? `cumAvgGolByDept.${visibleDepartments[0]}`
                      : 'cumAvgGolTotal'
                  }
                  name={
                    deptFilter !== 'ALL' && visibleDepartments.length === 1
                      ? `Gol Cumulat Foi Parcurs ${visibleDepartments[0]} (L/100)`
                      : 'Gol Cumulat Foi Parcurs (L/100)'
                  }
                  stroke="#0f172a"
                  strokeWidth={2.5}
                  dot={{ r: visibleReportMonths.length === 1 ? 6 : 3.5, fill: '#0f172a' }}
                  connectNulls
                  isAnimationActive={false}
                />
                {hasVolvoMonthlyAnnual && (
                  <Line
                    yAxisId="cons"
                    type="monotone"
                    dataKey={
                      deptFilter !== 'ALL' && visibleDepartments.length === 1
                        ? `cumVolvoAvgGolByDept.${visibleDepartments[0]}`
                        : 'cumVolvoAvgGolTotal'
                    }
                    name={
                      deptFilter !== 'ALL' && visibleDepartments.length === 1
                        ? `Gol Cumulat Telematică ${visibleDepartments[0]} (L/100)`
                        : 'Gol Cumulat Telematică (L/100)'
                    }
                    stroke="#ea580c"
                    strokeWidth={2.5}
                    strokeDasharray="5 3"
                    dot={{ r: visibleReportMonths.length === 1 ? 6 : 3.5, fill: '#ea580c' }}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Cumulative Fuel Trend per Department */}
        <div ref={chart2Ref} className="rounded-lg bg-white">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-900">
                Consum Gol Cumulat — {visibleDepartments.join(' vs. ')}
              </h4>
              <p className="text-[11px] text-slate-500">
                Media cumulată Gol (L/100 km) în {report.year}
              </p>
            </div>
            <button
              type="button"
              data-pdf-hide="true"
              onClick={() =>
                void handleExport(
                  'chart2',
                  chart2Ref.current,
                  `Comparatie Cumulativa Consum Gol ${report.year}`,
                  `Raport_Anual_${report.year}_Comparatie_Flote.pdf`
                )
              }
              disabled={exportingKey !== null}
              title="Exportă acest grafic ca PDF"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
            >
              <FileText className="h-3 w-3 text-red-700" />
              <span>{exportingKey === 'chart2' ? '...' : 'PDF'}</span>
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={visibleReportMonths}
                margin={{ top: 8, right: 16, left: -8, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  domain={[
                    (dataMin: number) => Math.max(0, Math.floor(dataMin - 2)),
                    (dataMax: number) => Math.ceil(dataMax + 2),
                  ]}
                  tickFormatter={(v: number) => `${v} L`}
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => {
                    const num = typeof value === 'number' ? value : Number(value);
                    return [
                      Number.isFinite(num) ? `${fmtRo(num, 2)} L/100` : '—',
                      String(name),
                    ];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                {visibleDepartments.flatMap((d, idx) => {
                  const style = getDeptStyle(d, idx);
                  const lines = [
                    <Line
                      key={`${d}-gits`}
                      type="monotone"
                      dataKey={`cumAvgGolByDept.${d}`}
                      name={`${d} Foi Parcurs (Gol)`}
                      stroke={style.stroke}
                      strokeWidth={d === 'COMUNITATE' ? 2 : 2.5}
                      strokeDasharray={d === 'COMUNITATE' ? '6 3' : undefined}
                      dot={{ r: visibleReportMonths.length === 1 ? 6 : 3.5, fill: style.stroke }}
                      connectNulls
                      isAnimationActive={false}
                    />,
                  ];
                  if (hasVolvoMonthlyAnnual) {
                    lines.push(
                      <Line
                        key={`${d}-volvo`}
                        type="monotone"
                        dataKey={`cumVolvoAvgGolByDept.${d}`}
                        name={`${d} Telematică (Gol)`}
                        stroke={style.stroke}
                        strokeOpacity={0.7}
                        strokeWidth={2}
                        strokeDasharray="2 3"
                        dot={{ r: visibleReportMonths.length === 1 ? 5 : 2.5, fill: '#ea580c', stroke: style.stroke }}
                        connectNulls
                        isAnimationActive={false}
                      />
                    );
                  }
                  return lines;
                })}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Monthly (Month-by-Month) & Multi-Year Annual Evolution by Department */}
      <div className="p-4 pt-0 grid grid-cols-1 gap-5 xl:grid-cols-2 border-t border-slate-100">
        {/* Chart 3: Monthly Evolution by Department (Non-cumulative, month by month) */}
        <div ref={chart3Ref} className="rounded-lg bg-white pt-4">
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-900">
                Evoluție Lunară ({report.year})
              </h4>
              <p className="text-[11px] text-slate-500">
                {monthlyMetric === 'gol'
                  ? `Consum Gol (L/100) / lună · ${visibleDepartments.join(', ')}`
                  : `Kilometraj lunar · ${visibleDepartments.join(', ')}`}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0" data-pdf-hide="true">
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMonthlyMetric('gol')}
                  className={`rounded-lg px-2.5 py-0.5 font-semibold transition-all ${
                    monthlyMetric === 'gol'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Consum Gol
                </button>
                <button
                  type="button"
                  onClick={() => setMonthlyMetric('km')}
                  className={`rounded-lg px-2.5 py-0.5 font-semibold transition-all ${
                    monthlyMetric === 'km'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  KM / Lună
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleExport(
                    'chart3',
                    chart3Ref.current,
                    `Evolutie Lunara pe Departamente ${report.year}`,
                    `Evolutie_Lunara_Departamente_${report.year}.pdf`
                  )
                }
                disabled={exportingKey !== null}
                title="Exportă graficul lunar pe departamente ca PDF"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <FileText className="h-3 w-3 text-red-700" />
                <span>{exportingKey === 'chart3' ? '...' : 'PDF'}</span>
              </button>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {monthlyMetric === 'gol' ? (
                <LineChart
                  data={visibleReportMonths}
                  margin={{ top: 8, right: 16, left: -8, bottom: 2 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickLine={false}
                    axisLine={{ stroke: '#cbd5e1' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickLine={false}
                    axisLine={false}
                    domain={[
                      (dataMin: number) => Math.max(0, Math.floor(dataMin - 2)),
                      (dataMax: number) => Math.ceil(dataMax + 2),
                    ]}
                    tickFormatter={(v: number) => `${v} L`}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => {
                      const num = typeof value === 'number' ? value : Number(value);
                      return [
                        Number.isFinite(num) ? `${fmtRo(num, 2)} L/100` : '—',
                        String(name),
                      ];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  {visibleDepartments.flatMap((d, idx) => {
                    const style = getDeptStyle(d, idx);
                    const lines = [
                      <Line
                        key={`${d}-gits`}
                        type="monotone"
                        dataKey={`avgGolByDept.${d}`}
                        name={`${d} Foi Parcurs (Gol)`}
                        stroke={style.stroke}
                        strokeWidth={2.5}
                        dot={{ r: visibleReportMonths.length === 1 ? 6 : 3.5, fill: style.stroke }}
                        connectNulls
                        isAnimationActive={false}
                      />,
                    ];
                    if (hasVolvoMonthlyAnnual) {
                      lines.push(
                        <Line
                          key={`${d}-volvo`}
                          type="monotone"
                          dataKey={`volvoAvgGolByDept.${d}`}
                          name={`${d} Telematică (Gol)`}
                          stroke={style.stroke}
                          strokeOpacity={0.72}
                          strokeWidth={2}
                          strokeDasharray="3 3"
                          dot={{ r: visibleReportMonths.length === 1 ? 5 : 2.5, fill: '#ea580c', stroke: style.stroke }}
                          connectNulls
                          isAnimationActive={false}
                        />
                      );
                    }
                    return lines;
                  })}
                </LineChart>
              ) : (
                <BarChart
                  data={visibleReportMonths}
                  margin={{ top: 8, right: 12, left: 0, bottom: 2 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickLine={false}
                    axisLine={{ stroke: '#cbd5e1' }}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) =>
                      v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`
                    }
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => {
                      const num = typeof value === 'number' ? value : Number(value);
                      return [
                        Number.isFinite(num)
                          ? `${Math.round(num).toLocaleString('ro-RO')} km`
                          : '—',
                        String(name),
                      ];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  {visibleDepartments.flatMap((d, idx) => {
                    const style = getDeptStyle(d, idx);
                    const bars = [
                      <Bar
                        key={`${d}-gits`}
                        dataKey={`kmByDept.${d}`}
                        name={`KM ${d} Foi Parcurs`}
                        fill={style.stroke}
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={false}
                      />,
                    ];
                    if (hasVolvoMonthlyAnnual) {
                      bars.push(
                        <Bar
                          key={`${d}-volvo`}
                          dataKey={`volvoKmByDept.${d}`}
                          name={`KM ${d} Telematică`}
                          fill={style.stroke}
                          fillOpacity={0.45}
                          stroke={style.stroke}
                          strokeWidth={1}
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={false}
                        />
                      );
                    }
                    return bars;
                  })}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 4: Annual Evolution by Department (Year-over-Year) */}
        <div ref={chart4Ref} className="rounded-lg bg-white pt-4">
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-900">
                Evoluție Anuală ({yearlyComparison.rows.map((r) => r.year).join(' vs ')})
              </h4>
              <p className="text-[11px] text-slate-500">
                {annualMetric === 'gol'
                  ? 'Consum mediu Gol (L/100) / dept.'
                  : 'Kilometraj total anual / dept.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0" data-pdf-hide="true">
              <div className="inline-flex rounded-xl bg-slate-100/90 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setAnnualMetric('gol')}
                  className={`rounded-lg px-2.5 py-0.5 font-semibold transition-all ${
                    annualMetric === 'gol'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Consum Gol
                </button>
                <button
                  type="button"
                  onClick={() => setAnnualMetric('km')}
                  className={`rounded-lg px-2.5 py-0.5 font-semibold transition-all ${
                    annualMetric === 'km'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  KM Anual
                </button>
              </div>
              <button
                type="button"
                onClick={() =>
                  void handleExport(
                    'chart4',
                    chart4Ref.current,
                    'Evolutie Anuala pe Departamente',
                    `Evolutie_Anuala_Departamente_${new Date().toISOString().slice(0, 10)}.pdf`
                  )
                }
                disabled={exportingKey !== null}
                title="Exportă graficul anual pe departamente ca PDF"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <FileText className="h-3 w-3 text-red-700" />
                <span>{exportingKey === 'chart4' ? '...' : 'PDF'}</span>
              </button>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={yearlyComparison.rows}
                margin={{ top: 8, right: 16, left: -4, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fontSize: 11, fill: '#475569', fontWeight: 600 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  domain={
                    annualMetric === 'gol'
                      ? [
                          (dataMin: number) => Math.max(0, Math.floor(dataMin - 2)),
                          (dataMax: number) => Math.ceil(dataMax + 2),
                        ]
                      : [0, 'auto']
                  }
                  tickFormatter={(v: number) =>
                    annualMetric === 'gol'
                      ? `${v} L`
                      : v >= 1000
                        ? `${Math.round(v / 1000)}k`
                        : `${v}`
                  }
                />
                <Tooltip
                  formatter={(value: unknown, name: unknown) => {
                    const num = typeof value === 'number' ? value : Number(value);
                    if (!Number.isFinite(num)) return ['—', String(name)];
                    return [
                      annualMetric === 'gol'
                        ? `${fmtRo(num, 2)} L/100`
                        : `${Math.round(num).toLocaleString('ro-RO')} km`,
                      String(name),
                    ];
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                {(deptFilter === 'ALL'
                  ? yearlyComparison.departments.filter((d) =>
                      isDeptIncludedInCharts(d, chartDepts)
                    )
                  : yearlyComparison.departments.includes(deptFilter)
                    ? [deptFilter]
                    : visibleDepartments
                ).flatMap((d, idx) => {
                  const style = getDeptStyle(d, idx);
                  const bars = [
                    <Bar
                      key={`${d}-gits`}
                      dataKey={annualMetric === 'gol' ? `golByDept.${d}` : `kmByDept.${d}`}
                      name={annualMetric === 'gol' ? `${d} Foi Parcurs (Gol)` : `KM ${d} Foi Parcurs`}
                      fill={style.stroke}
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={false}
                    />,
                  ];
                  if (yearlyComparison.hasVolvo) {
                    bars.push(
                      <Bar
                        key={`${d}-volvo`}
                        dataKey={annualMetric === 'gol' ? `volvoGolByDept.${d}` : `volvoKmByDept.${d}`}
                        name={annualMetric === 'gol' ? `${d} Telematică (Gol)` : `KM ${d} Telematică`}
                        fill={style.stroke}
                        fillOpacity={0.45}
                        stroke={style.stroke}
                        strokeWidth={1}
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={false}
                      />
                    );
                  }
                  return bars;
                })}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </section>
  );
};

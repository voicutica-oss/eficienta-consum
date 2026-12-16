import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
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
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  FileText,
  Minus,
  Search,
  TrendingUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { DriverEvolutionSummary } from '../types/fleet';
import { fmtRo, normalizeDeptName } from '../utils/fleetEngine';
import {
  appendDriverEvolutionTableToDoc,
  exportDriverEvolutionTableToPdf,
} from '../utils/exporters';
import {
  exportDomSectionsToPdf,
  exportSingleElementToPdf,
} from '../utils/pdfExport';
import { DualScrollContainer } from './DualScrollContainer';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { MonthMultiSelect } from './MonthMultiSelect';
import { useChartMinKm } from '../hooks/useChartMinKm';
import { ChartMinKmControl } from './ChartMinKmControl';

interface DriverEvolutionViewProps {
  months: { monthKey: string; label: string; shortLabel: string }[];
  drivers: DriverEvolutionSummary[];
  departments: string[];
  truckDeptFilter?: string;
  onChangeTruckDeptFilter?: (dept: string) => void;
  availableMonths?: { key: string; label: string }[];
  selectedMonths?: string[];
  onChangeMonths?: (months: string[]) => void;
  include2025?: boolean;
  onToggleInclude2025?: (next: boolean) => void;
  activeMonthCount?: number;
  onGoToImport: () => void;
}

type DeptFilter = string;
type CompareMetric =
  | 'avgGol'
  | 'volvoAvgGol'
  | 'avgPlin'
  | 'volvoAvgPlin'
  | 'diffFromNorm'
  | 'totalKm'
  | 'volvoKm';

const SERIES_COLORS = [
  '#0284c7', // sky-600
  '#334155', // slate-700
  '#059669', // emerald-600
  '#d97706', // amber-600
  '#dc2626', // red-600
  '#6366f1', // indigo-500
];

const METRIC_LABELS: Record<CompareMetric, string> = {
  avgGol: 'Consum Gol Foi Parcurs (L/100)',
  volvoAvgGol: 'Consum Gol Telematică (L/100)',
  avgPlin: 'Consum Plin Foi Parcurs (L/100)',
  volvoAvgPlin: 'Consum Plin Telematică (L/100)',
  diffFromNorm: 'Abatere vs. Normat (L/100)',
  totalKm: 'Kilometri Foi Parcurs (km)',
  volvoKm: 'Kilometri Telematică (km)',
};

interface SelectedChartPoint {
  monthKey: string;
  shortLabel: string;
  label: string;
  avgGol: number | null;
  avgPlin: number | null;
  volvoAvgGol: number | null;
  volvoAvgPlin: number | null;
  avgNormat: number | null;
  diffFromNorm: number | null;
  deltaGolPrev: number | null;
  totalKm: number;
  volvoKm: number;
  tripsCount: number;
  avgTon: number | null;
}

const SelectedDriverTooltip: React.FC<{
  active?: boolean;
  payload?: { payload?: SelectedChartPoint }[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const hasVolvo = pt.volvoAvgGol != null || pt.volvoAvgPlin != null || pt.volvoKm > 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg text-xs space-y-1.5 min-w-[235px]">
      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
        {pt.label}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">Consum Gol Foi Parcurs:</span>
        <span className="font-mono-num font-bold text-sky-700">
          {pt.avgGol != null ? `${fmtRo(pt.avgGol, 2)} L/100` : '—'}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">Consum Plin Foi Parcurs:</span>
        <span className="font-mono-num font-semibold text-slate-800">
          {pt.avgPlin != null ? `${fmtRo(pt.avgPlin, 2)} L/100` : '—'}
        </span>
      </div>
      {hasVolvo && (
        <>
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1">
            <span className="text-orange-700">Consum Gol Telematică:</span>
            <span className="font-mono-num font-bold text-orange-600">
              {pt.volvoAvgGol != null ? `${fmtRo(pt.volvoAvgGol, 2)} L/100` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-amber-900">Consum Plin Telematică:</span>
            <span className="font-mono-num font-semibold text-amber-800">
              {pt.volvoAvgPlin != null ? `${fmtRo(pt.volvoAvgPlin, 2)} L/100` : '—'}
            </span>
          </div>
        </>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1">
        <span className="text-slate-600">Consum Normat:</span>
        <span className="font-mono-num font-semibold text-emerald-700">
          {pt.avgNormat != null ? `${fmtRo(pt.avgNormat, 2)} L/100` : '—'}
        </span>
      </div>
      {pt.diffFromNorm != null && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-1">
          <span className="text-slate-600">Față de normat:</span>
          <span
            className={`font-mono-num font-bold ${
              pt.diffFromNorm <= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {pt.diffFromNorm > 0 ? `+${fmtRo(pt.diffFromNorm, 2)}` : fmtRo(pt.diffFromNorm, 2)} L/100
          </span>
        </div>
      )}
      {pt.deltaGolPrev != null && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-600">Față de luna ant.:</span>
          <span
            className={`font-mono-num font-semibold ${
              pt.deltaGolPrev < -0.05
                ? 'text-emerald-700'
                : pt.deltaGolPrev > 0.05
                  ? 'text-red-700'
                  : 'text-slate-600'
            }`}
          >
            {pt.deltaGolPrev > 0 ? `+${fmtRo(pt.deltaGolPrev, 2)}` : fmtRo(pt.deltaGolPrev, 2)} L/100
          </span>
        </div>
      )}
      <div className="text-[10px] text-slate-400 font-mono-num pt-0.5">
        {pt.tripsCount} curse · FP: {pt.totalKm.toLocaleString('ro-RO')} km
        {pt.volvoKm > 0 ? ` · T: ${Math.round(pt.volvoKm).toLocaleString('ro-RO')} km` : ''}
        {pt.avgTon != null ? ` · ${fmtRo(pt.avgTon, 1)} t` : ''}
      </div>
    </div>
  );
};

export const DriverEvolutionView: React.FC<DriverEvolutionViewProps> = ({
  months,
  drivers,
  departments,
  truckDeptFilter = 'ALL',
  onChangeTruckDeptFilter,
  availableMonths = [],
  selectedMonths = ['ALL'],
  onChangeMonths,
  include2025 = false,
  onToggleInclude2025,
  activeMonthCount,
  onGoToImport,
}) => {
  const [deptFilter, setDeptFilter] = useState<DeptFilter>('EXTERN');
  const [metric, setMetric] = useState<CompareMetric>('avgGol');
  const [search, setSearch] = useState('');
  const [includeLiquidated, setIncludeLiquidated] = useState(false);
  const [selectedDriverKey, setSelectedDriverKey] = useState<string>('');
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const [exportingPdf, setExportingPdf] = useState<'all' | 'profile' | 'multi' | null>(null);
  const profileCardRef = useRef<HTMLElement>(null);
  const multiCardRef = useRef<HTMLElement>(null);

  const effectiveMonthsCount = activeMonthCount ?? Math.max(1, months.length);
  const isInternDept = normalizeDeptName(deptFilter) === 'INTERN';
  const minKmCtrl = useChartMinKm(effectiveMonthsCount, isInternDept ? 500 : 10000);

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_driver_evo_v3',
    {
      cmp: 48,
      sofer: 152,
      dept: 88,
      totalKm: 106,
      avgGol: 94,
      normat: 88,
      evol: 92,
    },
    36
  );
  const cmpW = getWidth('cmp', 48);
  const soferW = getWidth('sofer', 152);
  const totalEvoTableWidth =
    cmpW +
    soferW +
    getWidth('dept', 88) +
    getWidth('totalKm', 106) +
    getWidth('avgGol', 94) +
    getWidth('normat', 88) +
    getWidth('evol', 92) +
    months.reduce((sum, m) => sum + getWidth(`m_${m.monthKey}`, 88), 0);

  const allDriverNames = useMemo(() => {
    const set = new Set<string>();
    for (const d of drivers) {
      if (d.displayName) set.add(d.displayName);
    }
    return Array.from(set).sort();
  }, [drivers]);

  const filteredDrivers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return drivers.filter((d) => {
      if (!includeLiquidated && d.isLiquidated) return false;
      if (Math.max(d.totalKm, d.overallVolvoKm ?? 0) < minKmCtrl.value) return false;
      if (
        deptFilter !== 'ALL' &&
        normalizeDeptName(d.dept) !== normalizeDeptName(deptFilter)
      ) {
        return false;
      }
      if (q && !d.displayName.toLowerCase().includes(q) && !d.driverKey.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [drivers, includeLiquidated, deptFilter, search, minKmCtrl.value]);

  // Keep selectedDriverKey valid
  useEffect(() => {
    if (filteredDrivers.length === 0) {
      setSelectedDriverKey('');
      return;
    }
    if (!filteredDrivers.some((d) => d.driverKey === selectedDriverKey)) {
      const multiMonthFirst = filteredDrivers.find((d) => d.activeMonthsCount > 1);
      setSelectedDriverKey((multiMonthFirst || filteredDrivers[0]).driverKey);
    }
  }, [filteredDrivers, selectedDriverKey]);

  // Initialize comparison set with top 5 multi-month drivers when data loads/changes
  useEffect(() => {
    if (filteredDrivers.length === 0) {
      setCompareKeys([]);
      return;
    }
    setCompareKeys((prev) => {
      const stillValid = prev.filter((k) => filteredDrivers.some((d) => d.driverKey === k));
      if (stillValid.length > 0) return stillValid;
      return filteredDrivers.slice(0, Math.min(5, filteredDrivers.length)).map((d) => d.driverKey);
    });
  }, [filteredDrivers]);

  const selectedDriver = useMemo(
    () =>
      filteredDrivers.find((d) => d.driverKey === selectedDriverKey) ||
      filteredDrivers[0] ||
      null,
    [filteredDrivers, selectedDriverKey]
  );

  const selectedChartData = useMemo<SelectedChartPoint[]>(() => {
    if (!selectedDriver) return [];
    return months.map((m) => {
      const pt = selectedDriver.monthsMap[m.monthKey];
      return {
        monthKey: m.monthKey,
        shortLabel: m.shortLabel,
        label: m.label,
        avgGol: pt?.avgGol != null ? Math.round(pt.avgGol * 100) / 100 : null,
        avgPlin: pt?.avgPlin != null ? Math.round(pt.avgPlin * 100) / 100 : null,
        volvoAvgGol: pt?.volvoAvgGol != null ? Math.round(pt.volvoAvgGol * 100) / 100 : null,
        volvoAvgPlin: pt?.volvoAvgPlin != null ? Math.round(pt.volvoAvgPlin * 100) / 100 : null,
        avgNormat: pt?.avgNormat != null ? Math.round(pt.avgNormat * 100) / 100 : null,
        diffFromNorm: pt?.diffFromNorm != null ? Math.round(pt.diffFromNorm * 100) / 100 : null,
        deltaGolPrev: pt?.deltaGolPrev != null ? Math.round(pt.deltaGolPrev * 100) / 100 : null,
        totalKm: pt?.totalKm ?? 0,
        volvoKm: pt?.volvoKm ?? 0,
        tripsCount: pt?.tripsCount ?? 0,
        avgTon: pt?.avgTon ?? null,
      };
    });
  }, [selectedDriver, months]);

  const hasSelectedVolvo = useMemo(
    () => selectedChartData.some((p) => p.volvoAvgGol != null || p.volvoAvgPlin != null),
    [selectedChartData]
  );

  const comparedDrivers = useMemo(
    () =>
      compareKeys
        .map((k) => filteredDrivers.find((d) => d.driverKey === k))
        .filter((d): d is DriverEvolutionSummary => Boolean(d)),
    [compareKeys, filteredDrivers]
  );

  const multiChartData = useMemo(() => {
    return months.map((m) => {
      const row: Record<string, string | number | null> = {
        monthKey: m.monthKey,
        shortLabel: m.shortLabel,
        label: m.label,
      };
      for (const drv of comparedDrivers) {
        const pt = drv.monthsMap[m.monthKey];
        const raw = pt ? (pt[metric] ?? null) : null;
        const isKmMetric = metric === 'totalKm' || metric === 'volvoKm';
        row[drv.driverKey] =
          raw != null && Number.isFinite(raw)
            ? isKmMetric
              ? Math.round(raw)
              : Math.round(raw * 100) / 100
            : null;
      }
      return row;
    });
  }, [months, comparedDrivers, metric]);

  const toggleCompareDriver = (driverKey: string) => {
    setCompareKeys((prev) => {
      if (prev.includes(driverKey)) {
        return prev.filter((k) => k !== driverKey);
      }
      if (prev.length >= 6) {
        return [...prev.slice(1), driverKey];
      }
      return [...prev, driverKey];
    });
  };

  const applyPreset = (preset: 'top_km' | 'best_save' | 'worst_over') => {
    const pool = [...filteredDrivers].filter((d) => d.activeMonthsCount >= 1);
    if (preset === 'top_km') {
      setCompareKeys(pool.sort((a, b) => b.totalKm - a.totalKm).slice(0, 5).map((d) => d.driverKey));
    } else if (preset === 'best_save') {
      const ranked = pool
        .filter((d) => d.overallDiffNorm != null || d.overallSlopeGol != null)
        .sort(
          (a, b) =>
            (a.overallDiffNorm ?? a.overallSlopeGol ?? 0) -
            (b.overallDiffNorm ?? b.overallSlopeGol ?? 0)
        );
      setCompareKeys(ranked.slice(0, 5).map((d) => d.driverKey));
    } else {
      const ranked = pool
        .filter((d) => d.overallDiffNorm != null || d.overallSlopeGol != null)
        .sort(
          (a, b) =>
            (b.overallDiffNorm ?? b.overallSlopeGol ?? 0) -
            (a.overallDiffNorm ?? a.overallSlopeGol ?? 0)
        );
      setCompareKeys(ranked.slice(0, 5).map((d) => d.driverKey));
    }
  };

  if (months.length === 0 || drivers.length === 0) {
    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Evoluție Șoferi
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Evoluție lunară a consumului pe șofer
            </p>
          </div>

          {availableMonths.length > 0 && onChangeMonths && (
            <MonthMultiSelect
              availableMonths={availableMonths}
              selectedMonths={selectedMonths}
              onChangeMonths={onChangeMonths}
              include2025={include2025}
              onToggleInclude2025={onToggleInclude2025}
            />
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-sm text-slate-600">
            Nu există suficiente curse Foi Parcurs cu date calendaristice pentru perioada selectată.
          </p>
          <button
            type="button"
            onClick={onGoToImport}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-gradient-to-b from-slate-600 to-slate-700 px-4 py-2 text-xs font-semibold text-white hover:from-slate-700 hover:to-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Importă Foi Parcurs</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Header & Filter Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            Evoluție Șoferi
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {filteredDrivers.length} șoferi (&ge; {minKmCtrl.value.toLocaleString('ro-RO')} km) · {months.length} {months.length === 1 ? 'lună' : 'luni'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableMonths.length > 0 && onChangeMonths && (
            <MonthMultiSelect
              availableMonths={availableMonths}
              selectedMonths={selectedMonths}
              onChangeMonths={onChangeMonths}
              include2025={include2025}
              onToggleInclude2025={onToggleInclude2025}
            />
          )}

          <div className="inline-flex flex-wrap items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {['ALL', ...departments].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDeptFilter(d)}
                className={`rounded-md px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                  deptFilter === d
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {d === 'ALL' ? 'Toți' : d}
              </button>
            ))}
          </div>

          {onChangeTruckDeptFilter && (
            <select
              value={truckDeptFilter}
              onChange={(e) => onChangeTruckDeptFilter(e.target.value)}
              aria-label="Filtru departament camion"
              title="Filtrează consumurile doar pe camioanele din departamentul selectat"
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-600 focus:outline-none"
            >
              <option value="ALL">Camion: Toate</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  Camion: {d}
                </option>
              ))}
            </select>
          )}

          <ChartMinKmControl
            value={minKmCtrl.value}
            autoValue={minKmCtrl.autoValue}
            monthCount={minKmCtrl.monthCount}
            isCustom={minKmCtrl.isCustom}
            onChange={minKmCtrl.setValue}
            onReset={minKmCtrl.reset}
          />

          <div className="relative w-48 sm:w-56">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Scrie sau caută șofer..."
              list="driver-evolution-suggestions"
              className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:outline-none"
            />
            <datalist id="driver-evolution-suggestions">
              {allDriverNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Șterge căutarea"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={includeLiquidated}
              onChange={(e) => setIncludeLiquidated(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
            />
            <span className="whitespace-nowrap">Include lichidați</span>
          </label>

          <button
            type="button"
            onClick={async () => {
              if (exportingPdf) return;
              setExportingPdf('all');
              try {
                const blocks = [profileCardRef.current, multiCardRef.current].filter(
                  (el): el is HTMLElement => Boolean(el && el.offsetHeight > 0)
                );
                await exportDomSectionsToPdf({
                  blocks,
                  title: 'Evolutie Soferi pe Luni — Grafice & Tabel Comparativ',
                  subtitle: `Departament: ${deptFilter === 'ALL' ? 'Toti' : deptFilter} · ${filteredDrivers.length} soferi · ${months.length} luni`,
                  filename: `Evolutie_Soferi_${new Date().toISOString().slice(0, 10)}.pdf`,
                  afterBlocks: (doc) => {
                    appendDriverEvolutionTableToDoc(
                      doc,
                      null,
                      filteredDrivers,
                      months,
                      deptFilter
                    );
                  },
                });
              } finally {
                setExportingPdf(null);
              }
            }}
            disabled={exportingPdf !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingPdf === 'all' ? 'Se generează...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Focal Anchor 1: Individual Driver Month-over-Month Evolution Chart */}
      <section
        ref={profileCardRef}
        data-pdf-block="true"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="border-b border-slate-200 px-4 py-3 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp className="h-4 w-4 text-slate-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 truncate">
                Profil Șofer
              </h3>
              <p className="text-[11px] text-slate-500">
                Selectează un șofer pentru evoluția pe luni
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
            {filteredDrivers.length > 0 && (
              <>
                <select
                  value={selectedDriver?.driverKey || ''}
                  onChange={(e) => setSelectedDriverKey(e.target.value)}
                  aria-label="Selectează șofer pentru grafic"
                  className="max-w-[260px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
                >
                  {filteredDrivers.map((d) => (
                    <option key={d.driverKey} value={d.driverKey}>
                      {d.displayName} ({d.dept} · {d.totalKm.toLocaleString('ro-RO')} km)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-pdf-hide="true"
                  onClick={async () => {
                    if (!profileCardRef.current || exportingPdf) return;
                    setExportingPdf('profile');
                    try {
                      await exportSingleElementToPdf({
                        element: profileCardRef.current,
                        title: `Profil Sofer — ${selectedDriver?.displayName || 'Evolutie'}`,
                        subtitle: `${selectedDriver?.dept || ''} · ${months.length} luni`,
                        filename: `Profil_Sofer_${new Date().toISOString().slice(0, 10)}.pdf`,
                      });
                    } finally {
                      setExportingPdf(null);
                    }
                  }}
                  disabled={exportingPdf !== null}
                  title="Exportă profilul șoferului ca PDF"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileText className="h-3 w-3 text-red-700" />
                  <span>{exportingPdf === 'profile' ? '...' : 'PDF'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {selectedDriver ? (
          <>
            {/* Selected Driver KPI Strip */}
            <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40 lg:grid-cols-4">
              <div className="px-4 py-3 min-w-0">
                <div className="text-[11px] font-medium text-slate-500">Consum Gol Mediu (Foi Parcurs)</div>
                <div className="mt-0.5 font-mono-num text-lg font-bold text-sky-700 whitespace-nowrap">
                  {selectedDriver.overallAvgGol != null
                    ? `${fmtRo(selectedDriver.overallAvgGol, 2)}`
                    : '—'}{' '}
                  <span className="text-xs font-normal text-slate-500">L/100</span>
                </div>
                <div className="text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate">
                  Plin Foi Parcurs: {fmtRo(selectedDriver.overallAvgPlin, 2)} L/100
                </div>
                {(selectedDriver.overallVolvoAvgGol != null ||
                  selectedDriver.overallVolvoAvgPlin != null) && (
                  <div className="text-[11px] font-mono-num font-semibold text-orange-700 whitespace-nowrap truncate">
                    Telematică Gol: {fmtRo(selectedDriver.overallVolvoAvgGol, 2)} · Plin:{' '}
                    {fmtRo(selectedDriver.overallVolvoAvgPlin, 2)}
                  </div>
                )}
              </div>

              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">Normat Mediu Camioane</div>
                <div className="mt-0.5 font-mono-num text-lg font-bold text-slate-900">
                  {selectedDriver.overallAvgNormat != null
                    ? `${fmtRo(selectedDriver.overallAvgNormat, 2)}`
                    : '—'}{' '}
                  <span className="text-xs font-normal text-slate-500">L/100</span>
                </div>
                <div
                  className={`text-[11px] font-mono-num font-semibold ${
                    selectedDriver.overallDiffNorm == null
                      ? 'text-slate-400'
                      : selectedDriver.overallDiffNorm <= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                  }`}
                >
                  {selectedDriver.overallDiffNorm != null
                    ? `Abatere: ${
                        selectedDriver.overallDiffNorm > 0
                          ? `+${fmtRo(selectedDriver.overallDiffNorm, 2)}`
                          : fmtRo(selectedDriver.overallDiffNorm, 2)
                      } L/100`
                    : 'Fără normat asociat'}
                </div>
              </div>

              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">Tendință Lună-la-Lună</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono-num text-lg font-bold">
                  {selectedDriver.overallSlopeGol != null ? (
                    <>
                      {selectedDriver.overallSlopeGol < -0.05 ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <ArrowDownRight className="h-4 w-4" />
                          {fmtRo(selectedDriver.overallSlopeGol, 2)}
                        </span>
                      ) : selectedDriver.overallSlopeGol > 0.05 ? (
                        <span className="inline-flex items-center gap-1 text-red-700">
                          <ArrowUpRight className="h-4 w-4" />
                          +{fmtRo(selectedDriver.overallSlopeGol, 2)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <Minus className="h-4 w-4" />
                          {fmtRo(selectedDriver.overallSlopeGol, 2)}
                        </span>
                      )}
                      <span className="text-xs font-normal text-slate-500">L/100</span>
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500">
                  {selectedDriver.activeMonthsCount > 1
                    ? `Prima vs. ultima lună (${selectedDriver.activeMonthsCount} luni)`
                    : 'O singură lună activă'}
                </div>
              </div>

              <div className="px-4 py-3 min-w-0">
                <div className="text-[11px] font-medium text-slate-500">Activitate Totală (Foi Parcurs / Telematică)</div>
                <div className="mt-0.5 font-mono-num text-lg font-bold text-slate-900 whitespace-nowrap">
                  {selectedDriver.totalKm.toLocaleString('ro-RO')}{' '}
                  <span className="text-xs font-normal text-slate-500">km Foi Parcurs</span>
                </div>
                <div className="text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate">
                  {selectedDriver.totalTrips} curse · {selectedDriver.dept}
                  {(selectedDriver.overallVolvoKm ?? 0) > 0
                    ? ` · Telematică: ${Math.round(selectedDriver.overallVolvoKm!).toLocaleString('ro-RO')} km`
                    : ''}
                </div>
              </div>
            </div>

            <div className="p-4">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={selectedChartData}
                    margin={{ top: 10, right: 16, left: -10, bottom: 2 }}
                  >
                    <defs>
                      <linearGradient id="driverGolGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0284c7" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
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
                    <Tooltip content={<SelectedDriverTooltip />} />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Area
                      type="monotone"
                      dataKey="avgGol"
                      name="Consum Gol Foi Parcurs (L/100)"
                      stroke="#0284c7"
                      strokeWidth={2.5}
                      fill="url(#driverGolGrad)"
                      dot={{ r: months.length === 1 ? 6 : 4, fill: '#0284c7', stroke: '#ffffff', strokeWidth: 1.5 }}
                      activeDot={{ r: 6, fill: '#0284c7', stroke: '#ffffff', strokeWidth: 2 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="avgPlin"
                      name="Consum Plin Foi Parcurs (L/100)"
                      stroke="#334155"
                      strokeWidth={2}
                      dot={{ r: months.length === 1 ? 5 : 3, fill: '#334155' }}
                      connectNulls
                      isAnimationActive={false}
                    />
                    {hasSelectedVolvo && (
                      <>
                        <Line
                          type="monotone"
                          dataKey="volvoAvgGol"
                          name="Consum Gol Telematică (L/100)"
                          stroke="#ea580c"
                          strokeWidth={2.5}
                          dot={{ r: months.length === 1 ? 5 : 3.5, fill: '#ea580c' }}
                          activeDot={{ r: 6, fill: '#ea580c' }}
                          connectNulls
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="volvoAvgPlin"
                          name="Consum Plin Telematică (L/100)"
                          stroke="#9a3412"
                          strokeWidth={2}
                          strokeDasharray="4 3"
                          dot={{ r: months.length === 1 ? 4 : 2.5, fill: '#9a3412' }}
                          connectNulls
                          isAnimationActive={false}
                        />
                      </>
                    )}
                    <Line
                      type="monotone"
                      dataKey="avgNormat"
                      name="Consum Normat (L/100)"
                      stroke="#059669"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={{ r: months.length === 1 ? 5 : 3, fill: '#059669' }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-xs text-slate-500 space-y-2">
            <div>
              Niciun șofer nu corespunde filtrelor curente (&ge; {minKmCtrl.value.toLocaleString('ro-RO')} km).
            </div>
            {minKmCtrl.value > 0 && (
              <button
                type="button"
                onClick={() => minKmCtrl.setValue(0)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                Arată toți șoferii (Min KM = 0)
              </button>
            )}
          </div>
        )}
      </section>

      {/* Focal Anchor 2: Multi-Driver Month-by-Month Comparison */}
      <section
        ref={multiCardRef}
        data-pdf-block="true"
        className="rounded-xl border border-slate-200 bg-white overflow-hidden"
      >
        <div className="border-b border-slate-200 px-4 py-3 flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-slate-600 shrink-0" />
            <div>
              <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                Comparație Șoferi ({comparedDrivers.length}/6)
              </h3>
              <p className="text-[11px] text-slate-500">
                Compară până la 6 șoferi pe același grafic
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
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
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as CompareMetric)}
              aria-label="Metrică comparație șoferi"
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-600 focus:bg-white focus:outline-none"
            >
              {(Object.keys(METRIC_LABELS) as CompareMetric[]).map((k) => (
                <option key={k} value={k}>
                  {METRIC_LABELS[k]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => applyPreset('top_km')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Top 5 KM
            </button>
            <button
              type="button"
              onClick={() => applyPreset('best_save')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-emerald-700 hover:bg-emerald-50/50"
            >
              Top 5 Economie
            </button>
            <button
              type="button"
              onClick={() => applyPreset('worst_over')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-red-700 hover:bg-red-50/50"
            >
              Top 5 Depășire
            </button>
            <button
              type="button"
              data-pdf-hide="true"
              onClick={async () => {
                if (!multiCardRef.current || exportingPdf) return;
                setExportingPdf('multi');
                try {
                  await exportSingleElementToPdf({
                    element: multiCardRef.current,
                    title: `Comparatie Multi-Sofer — ${METRIC_LABELS[metric]}`,
                    subtitle: `${comparedDrivers.map((d) => d.displayName).join(', ')}`,
                    filename: `Comparatie_Soferi_${new Date().toISOString().slice(0, 10)}.pdf`,
                  });
                } finally {
                  setExportingPdf(null);
                }
              }}
              disabled={exportingPdf !== null || comparedDrivers.length === 0}
              title="Exportă graficul comparație multi-șofer ca PDF"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <FileText className="h-3 w-3 text-red-700" />
              <span>{exportingPdf === 'multi' ? '...' : 'PDF'}</span>
            </button>
          </div>
        </div>

        {/* Selected Drivers Strip */}
        {comparedDrivers.length > 0 && (
          <div className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            {comparedDrivers.map((drv, idx) => (
              <button
                key={drv.driverKey}
                type="button"
                onClick={() => toggleCompareDriver(drv.driverKey)}
                className="inline-flex items-center gap-1.5 text-slate-700 hover:text-slate-950 transition-colors"
                title="Click pentru a scoate din grafic"
              >
                <span
                  className="h-2.5 w-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                />
                <span className="font-medium">{drv.displayName}</span>
                <X className="h-3 w-3 text-slate-400" />
              </button>
            ))}
          </div>
        )}

        <div className="p-4">
          {comparedDrivers.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Selectează cel puțin un șofer din tabelul de mai jos pentru a vedea comparația grafică.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={multiChartData}
                  margin={{ top: 10, right: 16, left: -8, bottom: 2 }}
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
                      metric === 'totalKm' || metric === 'volvoKm'
                        ? `${v.toLocaleString('ro-RO')}`
                        : `${v} L`
                    }
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => {
                      const num = typeof value === 'number' ? value : Number(value);
                      if (!Number.isFinite(num)) return ['—', String(name)];
                      const formatted =
                        metric === 'totalKm' || metric === 'volvoKm'
                          ? `${Math.round(num).toLocaleString('ro-RO')} km`
                          : `${num > 0 && metric === 'diffFromNorm' ? '+' : ''}${fmtRo(num, 2)} L/100`;
                      return [formatted, String(name)];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  {comparedDrivers.map((drv, idx) => (
                    <Line
                      key={drv.driverKey}
                      type="monotone"
                      dataKey={drv.driverKey}
                      name={drv.displayName}
                      stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      strokeWidth={2.25}
                      dot={{ r: months.length === 1 ? 6 : 3.5 }}
                      activeDot={{ r: 6 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Month-over-Month Matrix Table */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
              Evoluție Lunară Șoferi
            </h3>
            <p className="text-[11px] text-slate-500">
              Click pe șofer pentru profil · bifează pentru comparație
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono-num text-[11px] text-slate-500">
              {filteredDrivers.length} șoferi afișați
            </span>
            <button
              type="button"
              onClick={() =>
                exportDriverEvolutionTableToPdf(filteredDrivers, months, deptFilter)
              }
              disabled={filteredDrivers.length === 0}
              title="Exportă tabelul evoluției pe luni ca PDF"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <FileText className="h-3 w-3 text-red-700" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        <DualScrollContainer maxHeightClass="max-h-[62vh]">
          <table
            style={{
              width: `${totalEvoTableWidth}px`,
              minWidth: `${totalEvoTableWidth}px`,
              maxWidth: `${totalEvoTableWidth}px`,
              tableLayout: 'fixed',
            }}
            className="border-separate border-spacing-0 text-left text-xs"
          >
            <colgroup>
              <col style={{ width: `${cmpW}px`, minWidth: `${cmpW}px`, maxWidth: `${cmpW}px` }} />
              <col style={{ width: `${soferW}px`, minWidth: `${soferW}px`, maxWidth: `${soferW}px` }} />
              {[
                { key: 'dept', fallback: 76 },
                { key: 'totalKm', fallback: 76 },
                { key: 'avgGol', fallback: 70 },
                { key: 'normat', fallback: 68 },
                { key: 'evol', fallback: 68 },
              ].map((col) => {
                const w = getWidth(col.key, col.fallback);
                return (
                  <col
                    key={col.key}
                    style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                  />
                );
              })}
              {months.map((m) => {
                const w = getWidth(`m_${m.monthKey}`, 74);
                return (
                  <col
                    key={m.monthKey}
                    style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                  />
                );
              })}
            </colgroup>
            <thead className="sticky top-0 z-30 bg-slate-100 text-slate-800">
              <tr>
                <th
                  style={{ width: `${cmpW}px`, minWidth: `${cmpW}px`, maxWidth: `${cmpW}px`, left: '0px' }}
                  className="sticky z-40 border-b border-r border-slate-200 bg-slate-100 px-1 py-2 text-center text-[11px] font-semibold align-middle whitespace-nowrap relative"
                >
                  <span className="block pr-1 truncate">Cmp</span>
                  <ColumnResizeHandle
                    onStartResize={(x) => startResize('cmp', x, 48)}
                    onReset={() => resetWidth('cmp')}
                  />
                </th>
                <th
                  style={{ width: `${soferW}px`, minWidth: `${soferW}px`, maxWidth: `${soferW}px`, left: `${cmpW}px` }}
                  className="sticky z-40 border-b border-r border-slate-200 bg-slate-100 px-2 py-2 text-[11px] font-semibold align-middle whitespace-nowrap relative"
                >
                  <span className="block pr-2 truncate">Șofer</span>
                  <ColumnResizeHandle
                    onStartResize={(x) => startResize('sofer', x, 152)}
                    onReset={() => resetWidth('sofer')}
                  />
                </th>
                {[
                  { key: 'dept', label: 'Dept.', align: 'left' as const, fallback: 88 },
                  { key: 'totalKm', label: 'KM Total', align: 'right' as const, fallback: 106 },
                  { key: 'avgGol', label: 'Medie Gol', align: 'right' as const, fallback: 94 },
                  { key: 'normat', label: 'Normat', align: 'right' as const, fallback: 88 },
                  { key: 'evol', label: 'Evoluție', align: 'right' as const, fallback: 92, rightBorder: true },
                ].map((col) => {
                  const w = getWidth(col.key, col.fallback);
                  return (
                    <th
                      key={col.key}
                      style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                      className={`relative border-b border-slate-200 bg-slate-100 px-2 py-2 text-[11px] font-semibold align-middle whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      } ${col.rightBorder ? 'border-r' : ''}`}
                    >
                      <span className="block pr-2 truncate" title={col.label}>
                        {col.label}
                      </span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startResize(col.key, x, col.fallback)}
                        onReset={() => resetWidth(col.key)}
                      />
                    </th>
                  );
                })}
                {months.map((m) => {
                  const mKey = `m_${m.monthKey}`;
                  const w = getWidth(mKey, 88);
                  return (
                    <th
                      key={m.monthKey}
                      style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                      className="relative border-b border-slate-200 bg-slate-100 px-2 py-2 text-right text-[11px] font-semibold align-middle whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate" title={m.shortLabel}>
                        {m.shortLabel}
                      </span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startResize(mKey, x, 88)}
                        onReset={() => resetWidth(mKey)}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filteredDrivers.map((drv) => {
                const isFocused = selectedDriver?.driverKey === drv.driverKey;
                const compareIdx = compareKeys.indexOf(drv.driverKey);
                const isCompared = compareIdx >= 0;
                const deptW = getWidth('dept', 76);
                const totalKmW = getWidth('totalKm', 76);
                const avgGolW = getWidth('avgGol', 70);
                const normatW = getWidth('normat', 68);
                const evolW = getWidth('evol', 68);

                return (
                  <tr
                    key={drv.driverKey}
                    className={`group transition-colors ${
                      isFocused ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td
                      style={{ width: `${cmpW}px`, minWidth: `${cmpW}px`, maxWidth: `${cmpW}px`, left: '0px' }}
                      className={`sticky z-20 border-b border-r border-slate-100 px-1 py-2 text-center align-top ${
                        isFocused ? 'bg-sky-50' : 'bg-white group-hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleCompareDriver(drv.driverKey)}
                        aria-label={`Compară ${drv.displayName}`}
                        className={`inline-flex h-5 w-5 items-center justify-center rounded border text-[10px] font-bold transition-colors ${
                          isCompared
                            ? 'border-transparent text-white'
                            : 'border-slate-300 bg-white text-transparent hover:border-slate-500'
                        }`}
                        style={
                          isCompared
                            ? {
                                backgroundColor:
                                  SERIES_COLORS[compareIdx % SERIES_COLORS.length],
                              }
                            : undefined
                        }
                      >
                        <Check className="h-3 w-3" />
                      </button>
                    </td>

                    <td
                      style={{ width: `${soferW}px`, minWidth: `${soferW}px`, maxWidth: `${soferW}px`, left: `${cmpW}px` }}
                      className={`sticky z-20 border-b border-r border-slate-100 px-2 py-2 align-top ${
                        isFocused ? 'bg-sky-50' : 'bg-white group-hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedDriverKey(drv.driverKey)}
                        className={`text-left font-semibold hover:underline whitespace-normal break-words leading-tight w-full block ${
                          isFocused ? 'text-sky-900' : 'text-slate-900'
                        }`}
                      >
                        {drv.displayName}
                      </button>
                      {drv.isLiquidated && (
                        <span className="text-[10px] text-slate-400">Lichidat</span>
                      )}
                    </td>

                    <td
                      style={{ width: `${deptW}px`, minWidth: `${deptW}px`, maxWidth: `${deptW}px` }}
                      className="border-b border-slate-100 px-2 py-2 text-slate-600 whitespace-normal break-words leading-tight align-top"
                    >
                      {drv.dept}
                    </td>

                    <td
                      style={{ width: `${totalKmW}px`, minWidth: `${totalKmW}px`, maxWidth: `${totalKmW}px` }}
                      className="border-b border-slate-100 px-2 py-2 text-right font-mono-num text-slate-700 whitespace-nowrap align-top"
                    >
                      {drv.totalKm.toLocaleString('ro-RO')}
                    </td>

                    <td
                      style={{ width: `${avgGolW}px`, minWidth: `${avgGolW}px`, maxWidth: `${avgGolW}px` }}
                      className="border-b border-slate-100 px-2 py-2 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap align-top"
                    >
                      {fmtRo(drv.overallAvgGol, 2)}
                    </td>

                    <td
                      style={{ width: `${normatW}px`, minWidth: `${normatW}px`, maxWidth: `${normatW}px` }}
                      className="border-b border-slate-100 px-2 py-2 text-right font-mono-num text-slate-600 whitespace-nowrap align-top"
                    >
                      {fmtRo(drv.overallAvgNormat, 2)}
                    </td>

                    <td
                      style={{ width: `${evolW}px`, minWidth: `${evolW}px`, maxWidth: `${evolW}px` }}
                      className="border-b border-r border-slate-100 px-2 py-2 text-right font-mono-num font-semibold whitespace-nowrap align-top"
                    >
                      {drv.overallSlopeGol != null ? (
                        <span
                          className={
                            drv.overallSlopeGol < -0.05
                              ? 'text-emerald-700'
                              : drv.overallSlopeGol > 0.05
                                ? 'text-red-700'
                                : 'text-slate-600'
                          }
                        >
                          {drv.overallSlopeGol > 0
                            ? `+${fmtRo(drv.overallSlopeGol, 2)}`
                            : fmtRo(drv.overallSlopeGol, 2)}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {months.map((m) => {
                      const w = getWidth(`m_${m.monthKey}`, 74);
                      const pt = drv.monthsMap[m.monthKey];
                      if (!pt || pt.avgGol == null) {
                        return (
                          <td
                            key={m.monthKey}
                            style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                            className="border-b border-slate-100 px-2 py-2 text-right font-mono-num text-slate-300 align-top"
                          >
                            —
                          </td>
                        );
                      }
                      const d = pt.deltaGolPrev;
                      return (
                        <td
                          key={m.monthKey}
                          style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                          className="border-b border-slate-100 px-2 py-2 text-right font-mono-num whitespace-nowrap align-top"
                        >
                          <div className="font-semibold text-slate-900">
                            {fmtRo(pt.avgGol, 2)}
                          </div>
                          {d != null && (
                            <div
                              className={`text-[10px] ${
                                d < -0.05
                                  ? 'text-emerald-700'
                                  : d > 0.05
                                    ? 'text-red-700'
                                    : 'text-slate-400'
                              }`}
                            >
                              {d > 0 ? `+${fmtRo(d, 2)}` : fmtRo(d, 2)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </DualScrollContainer>
      </section>
    </div>
  );
};

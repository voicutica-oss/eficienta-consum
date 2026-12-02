import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Download,
  Eye,
  EyeOff,
  FileText,
  Fuel,
  Gauge,
  RotateCcw,
  SlidersHorizontal,
  TrendingDown,
  Truck,
  Upload,
} from 'lucide-react';
import {
  AnalizaDeptRow,
  AnalysisSettings,
  AppStorageState,
  ComputedVolvoRow,
  FleetTruckMap,
  GitsRecord,
  LiquidatedDriverMap,
  MonthlyTrendPoint,
  RowStatus,
  SheetTab,
  UnregisteredDriverSuggestion,
} from '../types/fleet';
import {
  computeExcessLiters,
  DEFAULT_SETTINGS,
  fmtRo,
  getAllDepartments,
  getDiffFromNorm,
  getRowStatus,
  norm,
  plate,
} from '../utils/fleetEngine';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { StatusText } from './StatusText';
import { DualScrollContainer } from './DualScrollContainer';
import { MonthlyTrendChart } from './MonthlyTrendChart';
import { MonthlyTargetChart } from './MonthlyTargetChart';
import { AnnualReportSection } from './AnnualReportSection';
import { AnnualTopDriversSection } from './AnnualTopDriversSection';
import {
  appendDashboardStatusTableToDoc,
  exportDashboardStatusTableToPdf,
} from '../utils/exporters';
import {
  collectPdfBlocks,
  exportDomSectionsToPdf,
  exportSingleElementToPdf,
} from '../utils/pdfExport';

interface DashboardViewProps {
  fullState: AppStorageState;
  computedVolvo: ComputedVolvoRow[];
  analizaRows: AnalizaDeptRow[];
  gits: GitsRecord[];
  fleet: FleetTruckMap;
  liquidatedDrivers: LiquidatedDriverMap;
  monthlyTrend: MonthlyTrendPoint[];
  availableMonths: { key: string; label: string }[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
  settings: AnalysisSettings;
  onUpdateSettings: (next: AnalysisSettings) => void;
  hideCharts: boolean;
  onToggleHideCharts: () => void;
  onNavigate: (tab: SheetTab) => void;
  onExportBoth: () => void;
  departments: string[];
  unregisteredDrivers?: UnregisteredDriverSuggestion[];
  onQuickSaveDriver?: (driverKey: string, department: string, newName?: string) => void;
  onQuickSaveAllDrivers?: (
    items: Array<{ driverKey: string; department: string; newName?: string }>
  ) => void;
}

const TABLE_COLS = [
  { key: 'sofer', label: 'Șofer', align: 'left' },
  { key: 'camion', label: 'Camion', align: 'left' },
  { key: 'dept', label: 'Dept.', align: 'left' },
  { key: 'km', label: 'KM Volvo', align: 'right' },
  { key: 'w', label: 'Consum Gol Volvo (W)', align: 'right' },
  { key: 'golGits', label: 'Consum Gol GITS', align: 'right' },
  { key: 'normat', label: 'Normat', align: 'right' },
  { key: 'dif', label: 'Diferență', align: 'right' },
  { key: 'scor', label: 'Scor General', align: 'right' },
  { key: 'status', label: 'Status & Litri', align: 'left' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  sofer: 195,
  camion: 110,
  dept: 110,
  km: 95,
  w: 135,
  golGits: 120,
  normat: 90,
  dif: 95,
  scor: 105,
  status: 190,
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  fullState,
  computedVolvo,
  analizaRows,
  gits,
  fleet,
  liquidatedDrivers,
  monthlyTrend,
  availableMonths,
  selectedMonth,
  onChangeMonth,
  settings,
  onUpdateSettings,
  hideCharts,
  onToggleHideCharts,
  onNavigate,
  onExportBoth,
  departments,
  unregisteredDrivers = [],
  onQuickSaveDriver,
  onQuickSaveAllDrivers,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | RowStatus>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('EXTERN');
  const [exportingPdf, setExportingPdf] = useState<'dashboard' | 'dept' | null>(null);
  const captureContainerRef = useRef<HTMLDivElement>(null);
  const deptPerfRef = useRef<HTMLElement>(null);
  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_dashboard_v1',
    DEFAULT_WIDTHS,
    64
  );

  // Exclude liquidated drivers from active list display, while keeping ALL historical data in totals & analizaRows
  const activeComputedVolvo = useMemo(
    () => computedVolvo.filter((row) => !liquidatedDrivers[norm(row.c.name)]),
    [computedVolvo, liquidatedDrivers]
  );

  const kpis = useMemo(() => {
    const uniqueVolvoTrucks = new Set<string>();
    const uniqueGitsTrucks = new Set<string>();
    const uniqueAllTrucks = new Set<string>();
    const uniqueActiveDrivers = new Set<string>();

    let totalLitriGitsDirect = 0;
    let totalKmGitsDirect = 0;
    let gitsPlinNum = 0;
    let gitsPlinDen = 0;
    let gitsGolNum = 0;
    let gitsGolDen = 0;

    for (const g of gits) {
      const pl = plate(g.a);
      if (pl) {
        uniqueGitsTrucks.add(pl);
        uniqueAllTrucks.add(pl);
      }
      totalLitriGitsDirect += g.l || 0;
      totalKmGitsDirect += g.km || 0;
      if (g.full != null && g.full > 0 && g.km > 0) {
        gitsPlinNum += g.full * g.km;
        gitsPlinDen += g.km;
      }
      if (g.emp != null && g.emp > 0 && g.km > 0) {
        gitsGolNum += g.emp * g.km;
        gitsGolDen += g.km;
      }
    }

    let totalLitriVolvoEst = 0;
    let totalKmVolvoDirect = 0;
    let volvoPlinNum = 0;
    let volvoPlinDen = 0;
    let volvoGolNum = 0;
    let volvoGolDen = 0;
    let scoredKm = 0;
    let scoredSum = 0;
    let ecoKm = 0;
    let ecoSum = 0;

    let countEconomie = 0;
    let countNormal = 0;
    let countDepasire = 0;
    let countFaraNorma = 0;

    let totalLitersSaved = 0;
    let totalLitersExcess = 0;

    // Historical fleet totals include ALL rows (including liquidated drivers)
    for (const row of computedVolvo) {
      if (row.c.pl) {
        uniqueVolvoTrucks.add(row.c.pl);
        uniqueAllTrucks.add(row.c.pl);
      }
      const kmV = row.r.d ?? 0;
      totalKmVolvoDirect += kmV;
      if (kmV > 0 && (row.r.l ?? 0) > 0) {
        totalLitriVolvoEst += (kmV * (row.r.l as number)) / 100;
        volvoPlinNum += (row.r.l as number) * kmV;
        volvoPlinDen += kmV;
      }
      if (kmV > 0 && row.c.W != null && row.c.W > 0) {
        volvoGolNum += row.c.W * kmV;
        volvoGolDen += kmV;
      }
      if (row.c.sc != null && kmV > 0) {
        scoredSum += row.c.sc * kmV;
        scoredKm += kmV;
      }
      if (row.r.g != null && kmV > 0) {
        ecoSum += row.r.g * kmV;
        ecoKm += kmV;
      }

      const diff = getDiffFromNorm(row);
      const liters = computeExcessLiters(diff, row.r.d);
      const st = getRowStatus(row, settings.overLimitThreshold);
      if (st === 'Economie') {
        countEconomie++;
        if (liters != null) totalLitersSaved += liters;
      } else if (st === 'Normal') {
        countNormal++;
      } else if (st === 'Depășire') {
        countDepasire++;
        if (liters != null) totalLitersExcess += liters;
      } else if (!fleet[row.c.pl]?.vanduta) {
        countFaraNorma++;
      }
    }

    // Active driver aggregation for "% Șoferi cu Depășire Consum"
    const driverAgg = new Map<
      string,
      { diffWeightedSum: number; weightSum: number; dept: string }
    >();
    for (const row of activeComputedVolvo) {
      const nKey = norm(row.c.name);
      if (!nKey) continue;
      uniqueActiveDrivers.add(nKey);

      const diff = getDiffFromNorm(row);
      if (diff == null) continue;
      const w = (row.r.d ?? 0) > 0 ? (row.r.d as number) : (row.c.km ?? 0) > 0 ? (row.c.km as number) : 1;
      const prev = driverAgg.get(nKey) || {
        diffWeightedSum: 0,
        weightSum: 0,
        dept: row.c.dep || '—',
      };
      prev.diffWeightedSum += diff * w;
      prev.weightSum += w;
      driverAgg.set(nKey, prev);
    }

    let evaluatedDriversCount = 0;
    let overLimitDriversCount = 0;
    const deptStats = new Map<string, { total: number; over: number }>();

    for (const d of driverAgg.values()) {
      if (d.weightSum <= 0) continue;
      evaluatedDriversCount++;
      const avgDiff = d.diffWeightedSum / d.weightSum;
      const isOver = avgDiff > settings.overLimitThreshold;
      if (isOver) overLimitDriversCount++;

      const deptName = d.dept || '—';
      const ds = deptStats.get(deptName) || { total: 0, over: 0 };
      ds.total++;
      if (isOver) ds.over++;
      deptStats.set(deptName, ds);
    }

    const overLimitDriverPct =
      evaluatedDriversCount > 0 ? (overLimitDriversCount / evaluatedDriversCount) * 100 : null;

    const deptOverBreakdown = analizaRows
      .map((ar) => {
        const ds = deptStats.get(ar.departament);
        return {
          departament: ar.departament,
          pct: ds && ds.total > 0 ? (ds.over / ds.total) * 100 : null,
        };
      })
      .filter((x) => x.pct != null);

    return {
      totalLitriGits: totalLitriGitsDirect,
      totalKmGits: totalKmGitsDirect,
      avgPlinGits: gitsPlinDen > 0 ? gitsPlinNum / gitsPlinDen : 0,
      avgGolGits: gitsGolDen > 0 ? gitsGolNum / gitsGolDen : 0,
      totalLitriVolvoEst,
      totalKmVolvo: totalKmVolvoDirect,
      avgPlinVolvo: volvoPlinDen > 0 ? volvoPlinNum / volvoPlinDen : 0,
      avgGolVolvo: volvoGolDen > 0 ? volvoGolNum / volvoGolDen : 0,
      truckCount: uniqueAllTrucks.size,
      truckCountVolvo: uniqueVolvoTrucks.size,
      truckCountGits: uniqueGitsTrucks.size,
      driverCount: uniqueActiveDrivers.size,
      avgScore: scoredKm > 0 ? scoredSum / scoredKm : null,
      avgEconomiePct: ecoKm > 0 ? ecoSum / ecoKm : null,
      countEconomie,
      countNormal,
      countDepasire,
      countFaraNorma,
      totalLitersSaved,
      totalLitersExcess,
      evaluatedDriversCount,
      overLimitDriversCount,
      overLimitDriverPct,
      deptOverBreakdown,
    };
  }, [
    computedVolvo,
    activeComputedVolvo,
    analizaRows,
    gits,
    fleet,
    settings.overLimitThreshold,
  ]);

  const defaultTargetGol = useMemo(() => {
    let sum = 0;
    let weight = 0;
    for (const row of computedVolvo) {
      if (row.c.V != null && row.c.V > 0) {
        const w = (row.r.d ?? 0) > 0 ? (row.r.d as number) : 1;
        sum += row.c.V * w;
        weight += w;
      }
    }
    if (weight > 0) return sum / weight;
    const norms = Object.values(fleet)
      .filter((t) => !t.vanduta && t.n != null && t.n > 0)
      .map((t) => t.n as number);
    if (norms.length > 0) {
      return norms.reduce((a, b) => a + b, 0) / norms.length;
    }
    return null;
  }, [computedVolvo, fleet]);

  const maxDeptKm = useMemo(
    () =>
      Math.max(
        ...analizaRows.map((r) => Math.max(r.condusVolvoKm, r.kmGits)),
        1
      ),
    [analizaRows]
  );

  const { filteredRows, deptStatusCounts } = useMemo(() => {
    const withMeta = activeComputedVolvo.map((row) => {
      const diff = getDiffFromNorm(row);
      return {
        row,
        diff,
        liters: computeExcessLiters(diff, row.r.d),
        status: getRowStatus(row, settings.overLimitThreshold),
        isSold: Boolean(fleet[row.c.pl]?.vanduta),
      };
    });

    const byDept = withMeta.filter((x) => {
      if (deptFilter !== 'ALL' && x.row.c.dep !== deptFilter) return false;
      return true;
    });

    const counts = {
      ALL: byDept.length,
      Economie: byDept.filter((x) => x.status === 'Economie').length,
      Normal: byDept.filter((x) => x.status === 'Normal').length,
      Depășire: byDept.filter((x) => x.status === 'Depășire').length,
    };

    const list = byDept.filter((x) => {
      if (statusFilter !== 'ALL' && x.status !== statusFilter) return false;
      return true;
    });

    return {
      filteredRows: list.sort((a, b) => (b.row.r.d ?? 0) - (a.row.r.d ?? 0)),
      deptStatusCounts: counts,
    };
  }, [activeComputedVolvo, fleet, settings.overLimitThreshold, statusFilter, deptFilter]);

  const isDefaultSettings =
    Math.abs(settings.tonnageCoeff - DEFAULT_SETTINGS.tonnageCoeff) < 0.001 &&
    Math.abs(settings.overLimitThreshold - DEFAULT_SETTINGS.overLimitThreshold) < 0.001 &&
    settings.minKmScor === DEFAULT_SETTINGS.minKmScor &&
    settings.minKmAnaliza2 === DEFAULT_SETTINGS.minKmAnaliza2 &&
    settings.comunitateMinDays === DEFAULT_SETTINGS.comunitateMinDays;

  const monthLabel =
    selectedMonth === 'ALL'
      ? 'Toate lunile'
      : availableMonths.find((m) => m.key === selectedMonth)?.label || selectedMonth;

  const handleExportDashboardPdf = async () => {
    if (!captureContainerRef.current || exportingPdf) return;
    setExportingPdf('dashboard');
    try {
      const blocks = collectPdfBlocks(captureContainerRef.current);
      await exportDomSectionsToPdf({
        blocks,
        title: 'Dashboard Flota — KPI, Grafice & Raport Anual',
        subtitle: `Perioada: ${monthLabel} · Comunitate > ${settings.comunitateMinDays} zile · Prag +/-${settings.overLimitThreshold.toFixed(1)} L/100`,
        filename: `Dashboard_Flota_${new Date().toISOString().slice(0, 10)}.pdf`,
        afterBlocks: (doc) => {
          appendDashboardStatusTableToDoc(
            doc,
            null,
            filteredRows.map((x) => x.row),
            settings.overLimitThreshold
          );
        },
      });
    } finally {
      setExportingPdf(null);
    }
  };

  const handleExportDeptPerfPdf = async () => {
    if (!deptPerfRef.current || exportingPdf) return;
    setExportingPdf('dept');
    try {
      await exportSingleElementToPdf({
        element: deptPerfRef.current,
        title: 'Performanta Departamente',
        subtitle: `Perioada: ${monthLabel} · Comunitate > ${settings.comunitateMinDays} zile`,
        filename: `Performanta_Departamente_${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } finally {
      setExportingPdf(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Dashboard
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Date GITS &amp; Volvo Connect · Comunitate &gt; {settings.comunitateMinDays} zile
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {availableMonths.length > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <Calendar className="h-3.5 w-3.5 text-emerald-700" />
              <select
                value={selectedMonth}
                onChange={(e) => onChangeMonth(e.target.value)}
                aria-label="Selectează luna"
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
          )}

          <button
            type="button"
            onClick={onToggleHideCharts}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            {hideCharts ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{hideCharts ? 'Arată graficele' : 'Ascunde graficele'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('evolutie_soferi')}
            className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            Evoluție Șoferi
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analiza')}
            className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            ANALIZA
          </button>
          <button
            type="button"
            onClick={() => onNavigate('analiza2')}
            className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            analiza 2
          </button>
          <button
            type="button"
            onClick={onExportBoth}
            disabled={computedVolvo.length === 0 && gits.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-emerald-300" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportDashboardPdf()}
            disabled={(computedVolvo.length === 0 && gits.length === 0) || exportingPdf !== null}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingPdf === 'dashboard' ? 'Se generează...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {/* Formula Parameters Bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.035)] flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-700">
          <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600 shrink-0" />
          <span>
            <span className="font-semibold text-slate-900">Parametri:</span>{' '}
            Gol Volvo = Motor &minus; Tonaj &times;{' '}
            <span className="font-mono-num font-bold text-slate-900">
              {settings.tonnageCoeff.toFixed(2)}
            </span>{' '}
            · Prag{' '}
            <span className="font-mono-num font-bold text-slate-900">
              &plusmn;{settings.overLimitThreshold.toFixed(1)}
            </span>{' '}
            · Comunitate &gt;{' '}
            <span className="font-mono-num font-bold text-slate-900">
              {settings.comunitateMinDays} zile
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <label className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Coef. tonaj:
            </span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="3"
              value={settings.tonnageCoeff}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  tonnageCoeff: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-16 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Prag (L/100):
            </span>
            <input
              type="number"
              step="0.1"
              min="0.1"
              max="10"
              value={settings.overLimitThreshold}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  overLimitThreshold: Math.max(0.1, Number(e.target.value) || 0.5),
                })
              }
              className="w-16 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Comunitate &gt; (zile):
            </span>
            <input
              type="number"
              step="1"
              min="1"
              max="120"
              value={settings.comunitateMinDays}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  comunitateMinDays: Math.max(1, Math.round(Number(e.target.value) || 1)),
                })
              }
              aria-label="Zile minime cursă comunitate"
              className="w-16 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Min KM Scor:
            </span>
            <input
              type="number"
              step="50"
              min="0"
              max="50000"
              value={settings.minKmScor}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  minKmScor: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-18 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Min KM Top 3:
            </span>
            <input
              type="number"
              step="500"
              min="0"
              max="50000"
              value={settings.minKmAnaliza2}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  minKmAnaliza2: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-18 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          {!isDefaultSettings && (
            <button
              type="button"
              onClick={() => onUpdateSettings(DEFAULT_SETTINGS)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Resetează</span>
            </button>
          )}
        </div>
      </div>

      <div ref={captureContainerRef} className="space-y-4">
        {computedVolvo.length === 0 ? (
          <div className="space-y-5">
            {!hideCharts && monthlyTrend.length > 0 && (
              <div className="space-y-4">
                <MonthlyTargetChart
                  data={monthlyTrend}
                  defaultTargetGol={defaultTargetGol}
                  selectedMonth={selectedMonth}
                  onSelectMonth={onChangeMonth}
                />
                <MonthlyTrendChart
                  data={monthlyTrend}
                  selectedMonth={selectedMonth}
                  onSelectMonth={onChangeMonth}
                />
              </div>
            )}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
              <p className="text-sm text-slate-600">
                Nu există date Volvo încărcate pentru KPI-urile din Dashboard.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('import')}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800"
              >
                <Upload className="h-3.5 w-3.5 text-emerald-300" />
                <span>Importă Excel Volvo &amp; GITS</span>
              </button>
            </div>
            <AnnualReportSection
              state={fullState}
              comunitateMinDays={settings.comunitateMinDays}
            />
          </div>
        ) : (
          <>
            {/* Primary KPI Cards (5 cards with GITS + Volvo Connect parity & % Șoferi Depășire) */}
            <div
              data-pdf-block="true"
              className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
            >
            {/* Card 1: Consum Total (GITS & Volvo Connect) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Consum Total</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Fuel className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2 font-mono-num">
                  <span className="text-[11px] font-sans font-semibold text-slate-500">GITS</span>
                  <span className="text-lg font-bold text-slate-900">
                    {Math.round(kpis.totalLitriGits).toLocaleString('ro-RO')}{' '}
                    <span className="text-xs font-normal text-slate-500">L</span>
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 font-mono-num">
                  <span className="text-[11px] font-sans font-semibold text-slate-500">Volvo</span>
                  <span className="text-lg font-bold text-slate-700">
                    {Math.round(kpis.totalLitriVolvoEst).toLocaleString('ro-RO')}{' '}
                    <span className="text-xs font-normal text-slate-500">L</span>
                  </span>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 pt-2 space-y-0.5 text-[11px] text-slate-600 font-mono-num">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">GITS:</span>
                  <span>
                    Plin {fmtRo(kpis.avgPlinGits, 1)} · Gol {fmtRo(kpis.avgGolGits, 1)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">Volvo:</span>
                  <span>
                    Plin {fmtRo(kpis.avgPlinVolvo, 1)} · Gol {fmtRo(kpis.avgGolVolvo, 1)}
                  </span>
                </div>
              </div>
            </div>

            {/* Card 2: Camioane & KM (GITS & Volvo Connect) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Camioane &amp; KM</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Truck className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
                {kpis.truckCount}{' '}
                <span className="text-xs font-sans font-normal text-slate-500">
                  cam. · {kpis.driverCount} șoferi
                </span>
              </div>
              <div className="mt-3 border-t border-slate-100 pt-2 space-y-0.5 text-[11px] text-slate-600 font-mono-num">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">Volvo ({kpis.truckCountVolvo} cam.):</span>
                  <span className="font-semibold text-slate-800">
                    {kpis.totalKmVolvo.toLocaleString('ro-RO')} km
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">GITS ({kpis.truckCountGits} cam.):</span>
                  <span className="font-semibold text-slate-800">
                    {Math.round(kpis.totalKmGits).toLocaleString('ro-RO')} km
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Eficiență Medie */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Scor Mediu</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                  <Gauge className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900">
                {kpis.avgScore != null ? fmtRo(kpis.avgScore, 1) : '—'}{' '}
                <span className="text-xs font-sans font-normal text-slate-500">puncte</span>
              </div>
              <div className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500 font-mono-num">
                Economie Volvo: <span className="font-semibold text-slate-700">{kpis.avgEconomiePct != null ? `${fmtRo(kpis.avgEconomiePct, 1)}%` : '—'}</span>
              </div>
            </div>

            {/* Card 4: % Șoferi cu Depășire Limită Consum */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>% Depășire Limită</span>
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                    (kpis.overLimitDriverPct ?? 0) > 25
                      ? 'bg-red-50 text-red-600'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
              </div>
              <div
                className={`mt-2 font-mono-num text-2xl font-bold ${
                  kpis.overLimitDriverPct == null
                    ? 'text-slate-400'
                    : kpis.overLimitDriverPct > 25
                      ? 'text-red-700'
                      : 'text-emerald-700'
                }`}
              >
                {kpis.overLimitDriverPct != null
                  ? `${fmtRo(kpis.overLimitDriverPct, 1)}%`
                  : '—'}
              </div>
              <div className="mt-2.5 border-t border-slate-100 pt-2 space-y-0.5 text-[11px] text-slate-500 font-mono-num">
                <div>
                  {kpis.overLimitDriversCount} din {kpis.evaluatedDriversCount} șoferi
                </div>
                {kpis.deptOverBreakdown.length > 0 && (
                  <div className="text-[10px] truncate text-slate-400">
                    {kpis.deptOverBreakdown
                      .map((d) => `${d.departament} ${fmtRo(d.pct, 0)}%`)
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* Card 5: Distribuție Status (Economie / Normal / Depășire + Litri) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)] sm:col-span-2 lg:col-span-2 xl:col-span-1">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Status vs. Normat</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <TrendingDown className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2.5 grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100 pt-2.5 text-xs">
                <div className="pr-2">
                  <StatusText status="Economie" />
                  <div className="mt-1 font-mono-num text-lg font-bold text-emerald-700">
                    {kpis.countEconomie}
                  </div>
                  <div className="font-mono-num text-[10px] font-semibold text-emerald-600 truncate">
                    {Math.round(kpis.totalLitersSaved).toLocaleString('ro-RO')} L
                  </div>
                </div>
                <div className="px-2">
                  <StatusText status="Normal" />
                  <div className="mt-1 font-mono-num text-lg font-bold text-slate-800">
                    {kpis.countNormal}
                  </div>
                  <div className="font-mono-num text-[10px] text-slate-500">
                    în normă
                  </div>
                </div>
                <div className="pl-2">
                  <StatusText status="Depășire" />
                  <div className="mt-1 font-mono-num text-lg font-bold text-red-700">
                    {kpis.countDepasire}
                  </div>
                  <div className="font-mono-num text-[10px] font-semibold text-red-600 truncate">
                    +{Math.round(kpis.totalLitersExcess).toLocaleString('ro-RO')} L
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Recharts Monthly Evolution vs Target & Compact Monthly Cards */}
          {!hideCharts && (
            <div className="space-y-4">
              <MonthlyTargetChart
                data={monthlyTrend}
                defaultTargetGol={defaultTargetGol}
                selectedMonth={selectedMonth}
                onSelectMonth={onChangeMonth}
              />
              <MonthlyTrendChart
                data={monthlyTrend}
                selectedMonth={selectedMonth}
                onSelectMonth={onChangeMonth}
              />
            </div>
          )}

          {/* Annual Report Section (Full-Year Fleet Comparison + Recharts Cumulative Trend) */}
          <AnnualReportSection
            state={fullState}
            comunitateMinDays={settings.comunitateMinDays}
          />

          {/* Annual Top 3 Drivers Podium (Gold, Silver, Bronze) */}
          <AnnualTopDriversSection
            state={fullState}
            settings={settings}
            departments={getAllDepartments(fullState)}
            unregisteredDrivers={unregisteredDrivers}
            onQuickSaveDriver={onQuickSaveDriver}
            onQuickSaveAllDrivers={onQuickSaveAllDrivers}
          />

          {/* Compact Department Summary from analizaRows (EXTERN, INTERN, COMUNITATE) */}
          <section
            ref={deptPerfRef}
            data-pdf-block="true"
            className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
          >
            <div className="border-b border-slate-100 px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5">
                <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                  Performanță Departamente
                </h3>
                <span className="hidden sm:inline text-[11px] text-slate-500">
                  Comunitate &gt; {settings.comunitateMinDays} zile scăzut din Extern · GITS &amp; Volvo
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0" data-pdf-hide="true">
                <button
                  type="button"
                  onClick={() => void handleExportDeptPerfPdf()}
                  disabled={exportingPdf !== null}
                  title="Exportă Performanță Departamente ca PDF"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  <FileText className="h-3 w-3 text-red-700" />
                  <span>{exportingPdf === 'dept' ? '...' : 'PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('analiza')}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 hover:underline shrink-0"
                >
                  ANALIZA &rarr;
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 divide-y md:grid-cols-3 md:divide-y-0 md:divide-x divide-slate-100">
              {analizaRows.map((dept) => {
                const kmBarVal = dept.condusVolvoKm > 0 ? dept.condusVolvoKm : dept.kmGits;
                return (
                  <div
                    key={dept.departament}
                    className="p-4 space-y-2 transition-colors hover:bg-slate-50/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-bold tracking-tight text-slate-900">
                          {dept.departament}
                        </span>
                        <span className="font-mono-num text-[11px] text-slate-500 truncate">
                          {dept.truckCount} cam · {dept.driverCount} șof
                        </span>
                      </div>
                      <span className="font-mono-num text-xs font-bold text-slate-800 shrink-0">
                        {dept.medieScor != null ? `${fmtRo(dept.medieScor, 1)} p` : '—'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-slate-800"
                        style={{
                          width: `${Math.max(4, (kmBarVal / maxDeptKm) * 100)}%`,
                        }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-slate-600 font-mono-num">
                      <div>
                        Volvo: {dept.condusVolvoKm.toLocaleString('ro-RO')} km ·{' '}
                        {dept.litriVolvo.toLocaleString('ro-RO')} L
                      </div>
                      <div className="text-right">
                        GITS: {dept.kmGits.toLocaleString('ro-RO')} km ·{' '}
                        {dept.litriGits.toLocaleString('ro-RO')} L
                      </div>
                      <div>
                        V Plin/Gol: {fmtRo(dept.consumPlinVolvo, 1)} / {fmtRo(dept.consumGolVolvo, 1)}
                      </div>
                      <div className="text-right">
                        G Plin/Gol: {fmtRo(dept.condusPlinGits, 1)} / {fmtRo(dept.condusGolGits, 1)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Driver / Truck Status Table with Frozen Header & Name Column + Resizable Columns */}
          <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                  Status Șoferi &amp; Camioane
                </h3>
                <p className="text-[11px] text-slate-500">
                  {filteredRows.length} active · Prag &plusmn;{settings.overLimitThreshold.toFixed(1)} L/100
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  aria-label="Filtru departament status șoferi și camioane"
                  className="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      Dept: {d === 'EXTERN' ? 'EXTERN (Implicit)' : d}
                    </option>
                  ))}
                  <option value="ALL">Toate departamentele</option>
                </select>

                <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl bg-slate-100/90 p-0.5">
                  {(
                    [
                      { key: 'ALL', label: `Toate (${deptStatusCounts.ALL})` },
                      { key: 'Economie', label: `Economie (${deptStatusCounts.Economie})` },
                      { key: 'Normal', label: `Normal (${deptStatusCounts.Normal})` },
                      { key: 'Depășire', label: `Depășire (${deptStatusCounts.Depășire})` },
                    ] as const
                  ).map((item) => {
                    const active = statusFilter === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setStatusFilter(item.key)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    exportDashboardStatusTableToPdf(
                      filteredRows.map((x) => x.row),
                      settings.overLimitThreshold,
                      `Perioada: ${monthLabel} · Filtru: ${statusFilter} · ${filteredRows.length} active`
                    )
                  }
                  disabled={filteredRows.length === 0}
                  title="Exportă tabelul Status Șoferi & Camioane ca PDF"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40"
                >
                  <FileText className="h-3.5 w-3.5 text-red-700" />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            <DualScrollContainer maxHeightClass="max-h-[60vh]">
              <table className="w-max min-w-full table-fixed border-separate border-spacing-0 text-left text-xs">
                <thead className="sticky top-0 z-30 bg-slate-50/95 text-slate-600 backdrop-blur-xs">
                  <tr>
                    {TABLE_COLS.map((c, idx) => {
                      const w = getWidth(c.key);
                      const isFirst = idx === 0;
                      return (
                        <th
                          key={c.key}
                          style={{ width: `${w}px`, minWidth: `${w}px` }}
                          className={`relative border-b border-slate-200/90 bg-slate-50/95 px-3 py-2.5 text-[11px] font-semibold tracking-wide whitespace-nowrap ${
                            isFirst ? 'sticky left-0 z-40 border-r border-slate-200/80 px-4' : ''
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
                  {filteredRows.slice(0, 150).map(({ row, diff, liters, status, isSold }) => (
                    <tr key={`${row.idx}-${row.c.pl}`} className="group transition-colors hover:bg-emerald-50/35">
                      <td
                        style={{ width: `${getWidth('sofer')}px`, minWidth: `${getWidth('sofer')}px` }}
                        className="sticky left-0 z-20 border-b border-r border-slate-100 bg-white group-hover:bg-[#f4fbf7] px-4 py-2.5 font-semibold text-slate-900 truncate"
                      >
                        {row.c.name}
                      </td>
                      <td
                        style={{ width: `${getWidth('camion')}px` }}
                        className="border-b border-slate-100 px-3 py-2 font-mono-num font-semibold text-slate-800 truncate"
                      >
                        {row.c.pl}
                        {isSold && (
                          <span className="ml-1.5 text-[10px] font-sans font-medium text-slate-400">
                            (Vândută)
                          </span>
                        )}
                      </td>
                      <td
                        style={{ width: `${getWidth('dept')}px` }}
                        className="border-b border-slate-100 px-3 py-2 text-slate-600 truncate"
                      >
                        {row.c.dep}
                      </td>
                      <td
                        style={{ width: `${getWidth('km')}px` }}
                        className="border-b border-slate-100 px-3 py-2 text-right font-mono-num text-slate-800"
                      >
                        {Math.round(row.r.d ?? 0).toLocaleString('ro-RO')}
                      </td>
                      <td
                        style={{ width: `${getWidth('w')}px` }}
                        className="border-b border-slate-100 px-3 py-2 text-right font-mono-num text-slate-700"
                      >
                        {fmtRo(row.c.W, 2)}
                      </td>
                      <td
                        style={{ width: `${getWidth('golGits')}px` }}
                        className="border-b border-slate-100 px-3 py-2 text-right font-mono-num font-semibold text-slate-900"
                      >
                        {fmtRo(row.c.emp, 2)}
                      </td>
                      <td
                        style={{ width: `${getWidth('normat')}px` }}
                        className="border-b border-slate-100 px-3 py-2 text-right font-mono-num text-slate-600"
                      >
                        {isSold && row.c.V == null ? 'Vândută' : fmtRo(row.c.V, 2)}
                      </td>
                      <td
                        style={{ width: `${getWidth('dif')}px` }}
                        className={`border-b border-slate-100 px-3 py-2 text-right font-mono-num font-semibold ${
                          diff == null
                            ? 'text-slate-400'
                            : diff > settings.overLimitThreshold
                              ? 'text-red-700'
                              : diff < -settings.overLimitThreshold
                                ? 'text-emerald-700'
                                : 'text-slate-700'
                        }`}
                      >
                        {diff == null ? '—' : `${diff >= 0 ? '+' : ''}${fmtRo(diff, 2)}`}
                      </td>
                      <td
                        style={{ width: `${getWidth('scor')}px` }}
                        className={`border-b border-slate-100 px-3 py-2 text-right font-mono-num font-semibold ${
                          row.c.sc == null
                            ? 'text-slate-400'
                            : row.c.sc >= 100
                              ? 'text-emerald-700'
                              : row.c.sc < 70
                                ? 'text-red-700'
                                : 'text-slate-700'
                        }`}
                      >
                        {fmtRo(row.c.sc, 1)}
                      </td>
                      <td
                        style={{ width: `${getWidth('status')}px` }}
                        className="border-b border-slate-100 px-4 py-2 whitespace-nowrap"
                      >
                        {isSold && status === 'Fără normă' ? (
                          <span className="text-xs font-medium text-slate-500">Mașină vândută</span>
                        ) : (
                          <StatusText
                            status={status}
                            diffL100={diff}
                            liters={liters}
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DualScrollContainer>
          </section>
        </>
      )}
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { MonthMultiSelect } from './MonthMultiSelect';
import {
  AnalizaDeptRow,
  AnalysisSettings,
  AppStorageState,
  ComputedVolvoRow,
  FleetTruckMap,
  GitsRecord,
  LiquidatedDriverMap,
  MonthlyTrendPoint,
  QuickSaveDriverInput,
  RowStatus,
  SheetTab,
  UnregisteredDriverSuggestion,
} from '../types/fleet';
import {
  buildVolvoDeptWeightIndex,
  computeExcessLiters,
  computeMonthlyConsumptionTrend,
  DEFAULT_SETTINGS,
  filterStateByMonth,
  fmtRo,
  getAllDepartments,
  getDeptShareFromWeights,
  getDiffFromNorm,
  getRowStatus,
  isAutoExclusionDept,
  isNonOperationalDept,
  norm,
  normalizeDeptName,
  plate,
  resolveGitsEmptyConsumption,
  resolveGitsTripDept,
  resolveVolvoRowDeptWeights,
  toggleMonthSelection,
} from '../utils/fleetEngine';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { StatusText } from './StatusText';
import { DualScrollContainer } from './DualScrollContainer';
import { MonthlyTrendChart } from './MonthlyTrendChart';
import { MonthlyTargetChart } from './MonthlyTargetChart';
import { MonthlySummaryMetricsBar } from './MonthlySummaryMetricsBar';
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
  periodState?: AppStorageState;
  computedVolvo: ComputedVolvoRow[];
  analizaRows: AnalizaDeptRow[];
  gits: GitsRecord[];
  fleet: FleetTruckMap;
  liquidatedDrivers: LiquidatedDriverMap;
  monthlyTrend: MonthlyTrendPoint[];
  availableMonths: { key: string; label: string }[];
  selectedMonths: string[];
  onChangeMonths: (months: string[]) => void;
  include2025?: boolean;
  onToggleInclude2025?: (next: boolean) => void;
  activeMonthCount?: number;
  settings: AnalysisSettings;
  onUpdateSettings: (next: AnalysisSettings) => void;
  hideCharts: boolean;
  onToggleHideCharts: () => void;
  onNavigate: (tab: SheetTab) => void;
  onExportBoth: () => void;
  departments: string[];
  unregisteredDrivers?: UnregisteredDriverSuggestion[];
  onQuickSaveDriver?: (item: QuickSaveDriverInput) => void;
  onQuickSaveAllDrivers?: (items: QuickSaveDriverInput[]) => void;
}

const TABLE_COLS = [
  { key: 'sofer', label: 'Șofer', align: 'left' },
  { key: 'camion', label: 'Camion', align: 'left' },
  { key: 'dept', label: 'Dept.', align: 'left' },
  { key: 'km', label: 'KM Telematică', align: 'right' },
  { key: 'w', label: 'Consum Gol Telematică (W)', align: 'right' },
  { key: 'golGits', label: 'Consum Gol Foi Parcurs', align: 'right' },
  { key: 'normat', label: 'Normat', align: 'right' },
  { key: 'dif', label: 'Diferență', align: 'right' },
  { key: 'scor', label: 'Scor General', align: 'right' },
  { key: 'status', label: 'Status & Litri', align: 'left' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  sofer: 152,
  camion: 102,
  dept: 94,
  km: 106,
  w: 154,
  golGits: 132,
  normat: 90,
  dif: 96,
  scor: 112,
  status: 146,
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  fullState,
  periodState,
  computedVolvo,
  analizaRows,
  gits,
  fleet,
  liquidatedDrivers,
  monthlyTrend,
  availableMonths,
  selectedMonths,
  onChangeMonths,
  include2025 = false,
  onToggleInclude2025,
  activeMonthCount,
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
  const [globalDeptFilter, setGlobalDeptFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RowStatus>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [truckDeptFilter, setTruckDeptFilter] = useState<string>('ALL');
  const [exportingPdf, setExportingPdf] = useState<'dashboard' | 'dept' | null>(null);
  const captureContainerRef = useRef<HTMLDivElement>(null);
  const deptPerfRef = useRef<HTMLElement>(null);
  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_dashboard_v3',
    DEFAULT_WIDTHS,
    40
  );
  const totalStatusTableWidth = TABLE_COLS.reduce((sum, c) => sum + getWidth(c.key), 0);

  useEffect(() => {
    setDeptFilter(globalDeptFilter);
  }, [globalDeptFilter]);

  const allDeptOptions = useMemo(() => {
    const set = new Set<string>(['EXTERN', 'INTERN', 'COMUNITATE']);
    for (const d of getAllDepartments(fullState)) {
      const clean = normalizeDeptName(d);
      if (clean && !isNonOperationalDept(clean)) set.add(clean);
    }
    for (const d of departments) {
      const clean = normalizeDeptName(d);
      if (clean && !isNonOperationalDept(clean)) set.add(clean);
    }
    for (const r of analizaRows) {
      const clean = normalizeDeptName(r.departament);
      if (clean && !isNonOperationalDept(clean)) set.add(clean);
    }
    return Array.from(set);
  }, [fullState, departments, analizaRows]);

  const volvoDeptWeightIndex = useMemo(
    () =>
      buildVolvoDeptWeightIndex(
        gits,
        fullState,
        settings.comunitateMinDays,
        settings.disableComunitateDurationRule
      ),
    [gits, fullState, settings.comunitateMinDays, settings.disableComunitateDurationRule]
  );

  const deptGits = useMemo(() => {
    if (globalDeptFilter === 'ALL') return gits;
    return gits.filter(
      (g) =>
        resolveGitsTripDept(
          g,
          fullState,
          settings.comunitateMinDays,
          settings.disableComunitateDurationRule
        ) === globalDeptFilter
    );
  }, [
    gits,
    globalDeptFilter,
    fullState,
    settings.comunitateMinDays,
    settings.disableComunitateDurationRule,
  ]);

  const deptVolvoEntries = useMemo(() => {
    return computedVolvo
      .map((row) => {
        const weights = resolveVolvoRowDeptWeights(row, volvoDeptWeightIndex, fullState);
        const { share, dominantDept } = getDeptShareFromWeights(weights, globalDeptFilter);
        return { row, share, dominantDept };
      })
      .filter((entry) => entry.share > 0);
  }, [computedVolvo, globalDeptFilter, volvoDeptWeightIndex, fullState]);

  const deptComputedVolvo = useMemo(
    () => deptVolvoEntries.map((e) => e.row),
    [deptVolvoEntries]
  );

  const deptScaledVolvoRows = useMemo(
    () =>
      deptVolvoEntries.map(({ row, share }) =>
        share >= 0.9999
          ? row.r
          : {
              ...row.r,
              d: row.r.d != null ? row.r.d * share : row.r.d,
              litriVolvoAbs:
                row.r.litriVolvoAbs != null ? row.r.litriVolvoAbs * share : row.r.litriVolvoAbs,
            }
      ),
    [deptVolvoEntries]
  );

  const deptAnalizaRows = useMemo(() => {
    if (globalDeptFilter === 'ALL') return analizaRows;
    return analizaRows.filter(
      (r) => normalizeDeptName(r.departament) === globalDeptFilter
    );
  }, [analizaRows, globalDeptFilter]);

  const deptMonthlyTrend = useMemo(() => {
    if (globalDeptFilter === 'ALL') return monthlyTrend;
    return computeMonthlyConsumptionTrend(deptGits, {
      fleet,
      dept: fullState.dept,
      deptHistory: fullState.deptHistory,
      tonnageCoeff: settings.tonnageCoeff,
      normRules: fullState.normRules,
      volvo: deptScaledVolvoRows,
      liquidatedDrivers,
      excludedDrivers: fullState.excludedDrivers,
      comunitateMinDays: settings.comunitateMinDays,
      disableComunitateDurationRule: settings.disableComunitateDurationRule,
    });
  }, [
    globalDeptFilter,
    monthlyTrend,
    deptGits,
    fleet,
    fullState.dept,
    fullState.deptHistory,
    settings.tonnageCoeff,
    settings.comunitateMinDays,
    settings.disableComunitateDurationRule,
    fullState.normRules,
    deptScaledVolvoRows,
    liquidatedDrivers,
    fullState.excludedDrivers,
  ]);

  // Exclude liquidated, explicitly excluded & auto-excluded-dept drivers from active list display, while keeping ALL historical data in totals & analizaRows
  const isDriverInactive = (nameKey: string): boolean =>
    Boolean(
      liquidatedDrivers[nameKey] ||
        fullState.excludedDrivers?.[nameKey] ||
        isAutoExclusionDept(fullState.dept?.[nameKey])
    );

  const activeVolvoEntries = useMemo(
    () =>
      deptVolvoEntries.filter(({ row }) => !isDriverInactive(norm(row.c.name))),
    [deptVolvoEntries, liquidatedDrivers, fullState.excludedDrivers, fullState.dept]
  );

  const kpis = useMemo(() => {
    const uniqueVolvoTrucks = new Set<string>();
    const uniqueGitsTrucks = new Set<string>();
    const uniqueAllTrucks = new Set<string>();
    const uniqueActiveTrucks = new Set<string>();
    const uniqueAllDrivers = new Set<string>();
    const uniqueActiveDrivers = new Set<string>();

    const recordTruck = (pl: string, targetSet?: Set<string>) => {
      if (!pl) return;
      if (targetSet) targetSet.add(pl);
      uniqueAllTrucks.add(pl);
      const fl = fleet[pl];
      if (!fl?.vanduta && !fl?.exclusDinCalcul && !isAutoExclusionDept(fl?.d)) {
        uniqueActiveTrucks.add(pl);
      }
    };

    const recordDriver = (rawName: string | undefined) => {
      const nKey = norm(rawName);
      if (!nKey) return;
      uniqueAllDrivers.add(nKey);
      if (!isDriverInactive(nKey)) {
        uniqueActiveDrivers.add(nKey);
      }
    };

    let totalLitriGitsDirect = 0;
    let totalKmGitsDirect = 0;
    let gitsPlinNum = 0;
    let gitsPlinDen = 0;
    let gitsGolNum = 0;
    let gitsGolDen = 0;

    for (const g of deptGits) {
      const pl = plate(g.a);
      recordTruck(pl, uniqueGitsTrucks);
      recordDriver(g.b);
      recordDriver(g.c);
      totalLitriGitsDirect += g.l || 0;
      totalKmGitsDirect += g.km || 0;
      if (g.full != null && g.full > 0 && g.km > 0) {
        gitsPlinNum += g.full * g.km;
        gitsPlinDen += g.km;
      }
      if (g.km > 0) {
        const tripDept = resolveGitsTripDept(g, fullState, settings.comunitateMinDays);
        const resolvedEmp = resolveGitsEmptyConsumption(
          g,
          fleet,
          settings.tonnageCoeff,
          fullState.normRules,
          tripDept,
          fullState.dept,
          fullState.deptHistory
        );
        if (resolvedEmp != null && resolvedEmp > 0) {
          gitsGolNum += resolvedEmp * g.km;
          gitsGolDen += g.km;
        }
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

    // Historical fleet totals include ALL rows (including liquidated & excluded drivers)
    for (const { row, share } of deptVolvoEntries) {
      if (row.c.pl) {
        recordTruck(row.c.pl, uniqueVolvoTrucks);
      }
      recordDriver(row.c.name);
      const kmV = (row.r.d ?? 0) * share;
      totalKmVolvoDirect += kmV;
      if (kmV > 0 && (row.r.l ?? 0) > 0) {
        totalLitriVolvoEst += (kmV * (row.r.l as number)) / 100;
        volvoPlinNum += (row.r.l as number) * kmV;
        volvoPlinDen += kmV;
      } else if (row.r.litriVolvoAbs != null && row.r.litriVolvoAbs > 0) {
        totalLitriVolvoEst += row.r.litriVolvoAbs * share;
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
      const liters = computeExcessLiters(diff, kmV);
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
    for (const { row, share, dominantDept } of activeVolvoEntries) {
      const nKey = norm(row.c.name);
      if (!nKey) continue;
      uniqueActiveDrivers.add(nKey);

      const diff = getDiffFromNorm(row);
      if (diff == null) continue;
      const kmV = (row.r.d ?? 0) * share;
      const w =
        kmV > 0
          ? kmV
          : (row.c.km ?? 0) * share > 0
            ? (row.c.km as number) * share
            : share;
      const resolvedDept =
        globalDeptFilter !== 'ALL' ? globalDeptFilter : dominantDept || row.c.dep || '—';
      const prev = driverAgg.get(nKey) || {
        diffWeightedSum: 0,
        weightSum: 0,
        dept: resolvedDept,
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

    const deptOverBreakdown = deptAnalizaRows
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
      activeTruckCount: uniqueActiveTrucks.size,
      truckCountVolvo: uniqueVolvoTrucks.size,
      truckCountGits: uniqueGitsTrucks.size,
      totalDriverCount: uniqueAllDrivers.size,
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
    deptVolvoEntries,
    activeVolvoEntries,
    deptAnalizaRows,
    deptGits,
    fleet,
    liquidatedDrivers,
    fullState.excludedDrivers,
    fullState.dept,
    globalDeptFilter,
    settings.overLimitThreshold,
    settings.tonnageCoeff,
    settings.comunitateMinDays,
    fullState.normRules,
  ]);

  const defaultTargetGol = useMemo(() => {
    let sum = 0;
    let weight = 0;
    for (const { row, share } of deptVolvoEntries) {
      if (row.c.V != null && row.c.V > 0) {
        const kmV = (row.r.d ?? 0) * share;
        const w = kmV > 0 ? kmV : share;
        sum += row.c.V * w;
        weight += w;
      }
    }
    if (weight > 0) return sum / weight;
    const norms = Object.values(fleet)
      .filter(
        (t) =>
          !t.vanduta &&
          !t.exclusDinCalcul &&
          !isAutoExclusionDept(t.d) &&
          t.n != null &&
          t.n > 0 &&
          (globalDeptFilter === 'ALL' ||
            globalDeptFilter === 'COMUNITATE' ||
            normalizeDeptName(t.d) === globalDeptFilter)
      )
      .map((t) => t.n as number);
    if (norms.length > 0) {
      return norms.reduce((a, b) => a + b, 0) / norms.length;
    }
    return null;
  }, [deptVolvoEntries, fleet, globalDeptFilter]);

  const maxDeptKm = useMemo(
    () =>
      Math.max(
        ...deptAnalizaRows.map((r) => Math.max(r.condusVolvoKm, r.kmGits)),
        1
      ),
    [deptAnalizaRows]
  );

  const allActiveVolvoForTable = useMemo(
    () => computedVolvo.filter((row) => !liquidatedDrivers[norm(row.c.name)]),
    [computedVolvo, liquidatedDrivers]
  );

  const { filteredRows, deptStatusCounts } = useMemo(() => {
    const cleanDriverDept =
      deptFilter === 'ALL' ? 'ALL' : normalizeDeptName(deptFilter);
    const cleanTruckDept =
      truckDeptFilter === 'ALL' ? 'ALL' : normalizeDeptName(truckDeptFilter);

    const byDept = allActiveVolvoForTable
      .map((row) => {
        const weights = resolveVolvoRowDeptWeights(row, volvoDeptWeightIndex, fullState);
        const { share, dominantDept } = getDeptShareFromWeights(weights, cleanDriverDept);
        if (share <= 0) return null;
        if (cleanTruckDept !== 'ALL') {
          const matchesMaster = normalizeDeptName(row.c.z) === cleanTruckDept;
          const matchesPlateGits =
            (volvoDeptWeightIndex.plateWeights.get(row.c.pl)?.[cleanTruckDept] ?? 0) > 0;
          if (!matchesMaster && !matchesPlateGits) return null;
        }
        const rowKm = (row.r.d ?? 0) * share;
        const diff = getDiffFromNorm(row);
        return {
          row,
          rowKm,
          displayDept:
            cleanDriverDept !== 'ALL'
              ? cleanDriverDept
              : dominantDept || row.c.dep,
          diff,
          liters: computeExcessLiters(diff, rowKm),
          status: getRowStatus(row, settings.overLimitThreshold),
          isSold: Boolean(fleet[row.c.pl]?.vanduta),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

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
      filteredRows: list.sort((a, b) => b.rowKm - a.rowKm),
      deptStatusCounts: counts,
    };
  }, [
    allActiveVolvoForTable,
    volvoDeptWeightIndex,
    fullState,
    fleet,
    settings.overLimitThreshold,
    statusFilter,
    deptFilter,
    truckDeptFilter,
  ]);

  const isDefaultSettings =
    Math.abs(settings.tonnageCoeff - DEFAULT_SETTINGS.tonnageCoeff) < 0.001 &&
    Math.abs(settings.overLimitThreshold - DEFAULT_SETTINGS.overLimitThreshold) < 0.001 &&
    settings.minKmScor === DEFAULT_SETTINGS.minKmScor &&
    settings.minKmAnaliza2 === DEFAULT_SETTINGS.minKmAnaliza2 &&
    settings.comunitateMinDays === DEFAULT_SETTINGS.comunitateMinDays &&
    (!settings.chartDepts || Object.keys(settings.chartDepts).length === 0);

  const isAllMonths = selectedMonths.includes('ALL') || selectedMonths.length === 0;
  const monthLabel = isAllMonths
    ? include2025
      ? 'Tot anul (+ 2025)'
      : 'Tot anul (fără 2025)'
    : selectedMonths.length === 1
      ? availableMonths.find((m) => m.key === selectedMonths[0])?.label || selectedMonths[0]
      : `${selectedMonths.length} luni selectate`;

  const effectivePeriodState = useMemo(
    () =>
      periodState ??
      filterStateByMonth(
        fullState,
        selectedMonths,
        include2025,
        settings.comunitateMinDays,
        settings.disableComunitateDurationRule
      ),
    [
      periodState,
      fullState,
      selectedMonths,
      include2025,
      settings.comunitateMinDays,
      settings.disableComunitateDurationRule,
    ]
  );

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
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            Dashboard
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Date Foi Parcurs &amp; Telematică · Comunitate &gt; {settings.comunitateMinDays} zile
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200/90 bg-slate-100/90 p-0.5 text-xs">
            {['ALL', ...allDeptOptions].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setGlobalDeptFilter(d)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-all whitespace-nowrap ${
                  globalDeptFilter === d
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

          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(settings.disableComunitateDurationRule)}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  disableComunitateDurationRule: e.target.checked,
                })
              }
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-500 accent-slate-900"
            />
            <span className="text-slate-600 font-medium whitespace-nowrap">
              Dezactivează durată
            </span>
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
            {deptMonthlyTrend.length > 0 && (
              <MonthlySummaryMetricsBar
                data={deptMonthlyTrend}
                minKmPerMonth={globalDeptFilter === 'INTERN' ? 500 : 10000}
              />
            )}
            {!hideCharts && deptMonthlyTrend.length > 0 && (
              <div className="space-y-4">
                <MonthlyTargetChart
                  data={deptMonthlyTrend}
                  defaultTargetGol={defaultTargetGol}
                  selectedMonths={selectedMonths}
                  activeMonthCount={activeMonthCount}
                  onSelectMonth={(m) => onChangeMonths(toggleMonthSelection(selectedMonths, m))}
                />
                <MonthlyTrendChart
                  data={deptMonthlyTrend}
                  selectedMonths={selectedMonths}
                  activeMonthCount={activeMonthCount}
                  onSelectMonth={(m) => onChangeMonths(toggleMonthSelection(selectedMonths, m))}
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
                <span>Importă Excel Telematică &amp; Foi Parcurs</span>
              </button>
            </div>
            <AnnualReportSection
              state={effectivePeriodState}
              comunitateMinDays={settings.comunitateMinDays}
              disableComunitateDurationRule={settings.disableComunitateDurationRule}
              tonnageCoeff={settings.tonnageCoeff}
              departments={allDeptOptions}
              externalDeptFilter={globalDeptFilter}
              include2025={include2025}
              onToggleInclude2025={onToggleInclude2025}
              periodLabel={!isAllMonths ? monthLabel : undefined}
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
            <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span className="whitespace-nowrap truncate">Consum Total</span>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Fuel className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 space-y-1">
                <div className="flex items-baseline justify-between gap-2 font-mono-num">
                  <span className="text-[11px] font-sans font-semibold text-slate-500">Foi Parcurs</span>
                  <span className="text-base xl:text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                    {Math.round(kpis.totalLitriGits).toLocaleString('ro-RO')}{' '}
                    <span className="text-xs font-normal text-slate-500">L</span>
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 font-mono-num">
                  <span className="text-[11px] font-sans font-semibold text-slate-500">Telematică</span>
                  <span className="text-base xl:text-lg font-bold text-slate-700 whitespace-nowrap tabular-nums">
                    {Math.round(kpis.totalLitriVolvoEst).toLocaleString('ro-RO')}{' '}
                    <span className="text-xs font-normal text-slate-500">L</span>
                  </span>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 pt-2 space-y-0.5 text-[11px] text-slate-600 font-mono-num">
                <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                  <span className="font-sans text-slate-500">Foi Parcurs:</span>
                  <span>
                    Plin {fmtRo(kpis.avgPlinGits, 1)} · Gol {fmtRo(kpis.avgGolGits, 1)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                  <span className="font-sans text-slate-500">Telematică:</span>
                  <span>
                    Plin {fmtRo(kpis.avgPlinVolvo, 1)} · Gol {fmtRo(kpis.avgGolVolvo, 1)}
                  </span>
                </div>
              </div>
            </div>

            {/* Card 2: Camioane & KM (Total / Activi) */}
            <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span className="whitespace-nowrap truncate">Camioane &amp; KM</span>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Truck className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <div
                    className="font-mono-num text-xl font-bold text-slate-900 whitespace-nowrap tabular-nums"
                    title={`${kpis.truckCount} camioane în perioadă / ${kpis.activeTruckCount} active`}
                  >
                    {kpis.truckCount}
                    <span className="text-slate-300 font-semibold">/</span>
                    <span className="text-emerald-700">{kpis.activeTruckCount}</span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    Camioane/activi
                  </div>
                </div>
                <div className="min-w-0 text-right">
                  <div
                    className="font-mono-num text-xl font-bold text-slate-900 whitespace-nowrap tabular-nums"
                    title={`${kpis.totalDriverCount} șoferi în perioadă / ${kpis.driverCount} activi`}
                  >
                    {kpis.totalDriverCount}
                    <span className="text-slate-300 font-semibold">/</span>
                    <span className="text-emerald-700">{kpis.driverCount}</span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                    Șoferi/activi
                  </div>
                </div>
              </div>
              <div className="mt-2.5 border-t border-slate-100 pt-2 space-y-0.5 text-[11px] text-slate-600 font-mono-num">
                <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                  <span className="font-sans text-slate-500">Telematică ({kpis.truckCountVolvo} cam.):</span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {Math.round(kpis.totalKmVolvo).toLocaleString('ro-RO')} km
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                  <span className="font-sans text-slate-500">Foi Parcurs ({kpis.truckCountGits} cam.):</span>
                  <span className="font-semibold text-slate-800 tabular-nums">
                    {Math.round(kpis.totalKmGits).toLocaleString('ro-RO')} km
                  </span>
                </div>
              </div>
            </div>

            {/* Card 3: Eficiență Medie */}
            <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span className="whitespace-nowrap truncate">Scor Mediu</span>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                  <Gauge className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900 whitespace-nowrap tabular-nums">
                {kpis.avgScore != null ? fmtRo(kpis.avgScore, 1) : '—'}{' '}
                <span className="text-xs font-sans font-normal text-slate-500">puncte</span>
              </div>
              <div className="mt-3 border-t border-slate-100 pt-2 text-[11px] text-slate-500 font-mono-num whitespace-nowrap">
                Economie Volvo: <span className="font-semibold text-slate-700">{kpis.avgEconomiePct != null ? `${fmtRo(kpis.avgEconomiePct, 1)}%` : '—'}</span>
              </div>
            </div>

            {/* Card 4: % Șoferi cu Depășire Limită Consum */}
            <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span className="whitespace-nowrap truncate">% Depășire Limită</span>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    (kpis.overLimitDriverPct ?? 0) > 25
                      ? 'bg-red-50 text-red-600'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
              </div>
              <div
                className={`mt-2 font-mono-num text-2xl font-bold whitespace-nowrap tabular-nums ${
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
                <div className="whitespace-nowrap">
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
            <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] transition-shadow hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)] sm:col-span-2 lg:col-span-2 xl:col-span-1">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span className="whitespace-nowrap truncate">Status vs. Normat</span>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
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

          {deptMonthlyTrend.length > 0 && (
            <MonthlySummaryMetricsBar
              data={deptMonthlyTrend}
              minKmPerMonth={globalDeptFilter === 'INTERN' ? 500 : 10000}
            />
          )}

          {/* Recharts Monthly Evolution vs Target & Compact Monthly Cards */}
          {!hideCharts && (
            <div className="space-y-4">
              <MonthlyTargetChart
                data={deptMonthlyTrend}
                defaultTargetGol={defaultTargetGol}
                selectedMonths={selectedMonths}
                activeMonthCount={activeMonthCount}
                onSelectMonth={(m) => onChangeMonths(toggleMonthSelection(selectedMonths, m))}
              />
              <MonthlyTrendChart
                data={deptMonthlyTrend}
                selectedMonths={selectedMonths}
                activeMonthCount={activeMonthCount}
                onSelectMonth={(m) => onChangeMonths(toggleMonthSelection(selectedMonths, m))}
              />
            </div>
          )}

          {/* Annual Report Section (Period-filtered Fleet Comparison + Recharts Cumulative Trend) */}
          <AnnualReportSection
            state={effectivePeriodState}
            comunitateMinDays={settings.comunitateMinDays}
            disableComunitateDurationRule={settings.disableComunitateDurationRule}
            tonnageCoeff={settings.tonnageCoeff}
            departments={allDeptOptions}
            externalDeptFilter={globalDeptFilter}
            include2025={include2025}
            onToggleInclude2025={onToggleInclude2025}
            periodLabel={!isAllMonths ? monthLabel : undefined}
            chartDepts={settings.chartDepts}
            onToggleDeptInCharts={(deptName, included) => {
              const clean = normalizeDeptName(deptName);
              if (!clean) return;
              onUpdateSettings({
                ...settings,
                chartDepts: { ...(settings.chartDepts || {}), [clean]: included },
              });
            }}
          />

          {/* Top 3 Drivers Podium (Gold, Silver, Bronze) */}
          <AnnualTopDriversSection
            state={effectivePeriodState}
            settings={settings}
            departments={allDeptOptions}
            externalDeptFilter={globalDeptFilter}
            periodLabel={!isAllMonths ? monthLabel : undefined}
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
              <div className="flex items-baseline gap-2.5 min-w-0">
                <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                  Performanță Departamente
                </h3>
                <span className="hidden sm:inline text-[11px] text-slate-500 truncate">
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
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 hover:underline shrink-0 whitespace-nowrap"
                >
                  ANALIZA &rarr;
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 divide-y md:grid-cols-3 md:divide-y-0 md:divide-x divide-slate-100">
              {deptAnalizaRows.map((dept) => {
                const kmBarVal = dept.condusVolvoKm > 0 ? dept.condusVolvoKm : dept.kmGits;
                return (
                  <div
                    key={dept.departament}
                    className="min-w-0 p-4 space-y-2 transition-colors hover:bg-slate-50/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-bold tracking-tight text-slate-900 whitespace-nowrap">
                          {dept.departament}
                        </span>
                        <span className="font-mono-num text-[11px] text-slate-500 truncate tabular-nums">
                          {dept.truckCount} cam · {dept.driverCount} șof
                        </span>
                      </div>
                      <span className="font-mono-num text-xs font-bold text-slate-800 shrink-0 whitespace-nowrap tabular-nums">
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
                    <div className="space-y-1 text-[11px] text-slate-600 font-mono-num tabular-nums">
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="font-sans text-slate-500">Telematică:</span>
                        <span className="truncate font-medium text-slate-700">
                          {dept.condusVolvoKm.toLocaleString('ro-RO')} km · {dept.litriVolvo.toLocaleString('ro-RO')} L
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <span className="font-sans text-slate-500">Foi Parcurs:</span>
                        <span className="truncate font-medium text-slate-700">
                          {dept.kmGits.toLocaleString('ro-RO')} km · {dept.litriGits.toLocaleString('ro-RO')} L
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[10.5px] whitespace-nowrap">
                        <span>
                          T Plin/Gol: {fmtRo(dept.consumPlinVolvo, 1)} / {fmtRo(dept.consumGolVolvo, 1)}
                        </span>
                        <span>
                          G Plin/Gol: {fmtRo(dept.condusPlinGits, 1)} / {fmtRo(dept.condusGolGits, 1)}
                        </span>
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
              <div className="min-w-0">
                <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                  Status Șoferi &amp; Camioane
                </h3>
                <p className="text-[11px] text-slate-500">
                  {!isAllMonths ? `Perioada: ${monthLabel} · ` : ''}
                  {filteredRows.length} active · Prag &plusmn;{settings.overLimitThreshold.toFixed(1)} L/100
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  aria-label="Filtru departament șofer status șoferi și camioane"
                  className="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">Șofer: Toate</option>
                  {allDeptOptions.map((d) => (
                    <option key={d} value={d}>
                      Șofer: {d}
                    </option>
                  ))}
                </select>

                <select
                  value={truckDeptFilter}
                  onChange={(e) => setTruckDeptFilter(e.target.value)}
                  aria-label="Filtru departament camion status șoferi și camioane"
                  className="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">Camion: Toate</option>
                  {allDeptOptions.map((d) => (
                    <option key={d} value={d}>
                      Camion: {d}
                    </option>
                  ))}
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
              <table
                style={{
                  width: `${totalStatusTableWidth}px`,
                  minWidth: `${totalStatusTableWidth}px`,
                  maxWidth: `${totalStatusTableWidth}px`,
                  tableLayout: 'fixed',
                }}
                className="border-separate border-spacing-0 text-left text-xs"
              >
                <colgroup>
                  {TABLE_COLS.map((c) => {
                    const w = getWidth(c.key);
                    return (
                      <col
                        key={c.key}
                        style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                      />
                    );
                  })}
                </colgroup>
                <thead className="sticky top-0 z-30 bg-slate-50/95 text-slate-600 backdrop-blur-xs">
                  <tr>
                    {TABLE_COLS.map((c, idx) => {
                      const w = getWidth(c.key);
                      const isFirst = idx === 0;
                      return (
                        <th
                          key={c.key}
                          style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                          className={`relative border-b border-slate-200/90 bg-slate-50/95 px-2 py-2 align-middle text-[11px] font-semibold tracking-wide whitespace-nowrap ${
                            isFirst ? 'sticky left-0 z-40 border-r border-slate-200/80 px-2.5' : ''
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
                  {filteredRows.slice(0, 150).map(({ row, rowKm, displayDept, diff, liters, status, isSold }) => {
                    const soferW = getWidth('sofer');
                    const camW = getWidth('camion');
                    const deptW = getWidth('dept');
                    const kmW = getWidth('km');
                    const wCol = getWidth('w');
                    const golGW = getWidth('golGits');
                    const normW = getWidth('normat');
                    const difW = getWidth('dif');
                    const scorW = getWidth('scor');
                    const stW = getWidth('status');
                    return (
                    <tr key={`${row.idx}-${row.c.pl}`} className="group transition-colors hover:bg-emerald-50/35">
                      <td
                        style={{ width: `${soferW}px`, minWidth: `${soferW}px`, maxWidth: `${soferW}px` }}
                        className="sticky left-0 z-20 border-b border-r border-slate-100 bg-white group-hover:bg-[#f4fbf7] px-2.5 py-2 font-semibold text-slate-900 whitespace-normal break-words leading-tight align-top"
                      >
                        {row.c.name}
                      </td>
                      <td
                        style={{ width: `${camW}px`, minWidth: `${camW}px`, maxWidth: `${camW}px` }}
                        className="border-b border-slate-100 px-2 py-2 font-mono-num font-semibold text-slate-800 whitespace-normal break-words leading-tight align-top"
                      >
                        {row.c.pl}
                        {isSold && (
                          <span className="ml-1 text-[10px] font-sans font-medium text-slate-400">
                            (Vândută)
                          </span>
                        )}
                      </td>
                      <td
                        style={{ width: `${deptW}px`, minWidth: `${deptW}px`, maxWidth: `${deptW}px` }}
                        className="border-b border-slate-100 px-2 py-2 text-slate-600 whitespace-normal break-words leading-tight align-top"
                      >
                        {displayDept}
                      </td>
                      <td
                        style={{ width: `${kmW}px`, minWidth: `${kmW}px`, maxWidth: `${kmW}px` }}
                        className="border-b border-slate-100 px-2 py-2 text-right font-mono-num text-slate-800 whitespace-nowrap align-top"
                      >
                        {Math.round(rowKm).toLocaleString('ro-RO')}
                      </td>
                      <td
                        style={{ width: `${wCol}px`, minWidth: `${wCol}px`, maxWidth: `${wCol}px` }}
                        className="border-b border-slate-100 px-2 py-2 text-right font-mono-num text-slate-700 whitespace-nowrap align-top"
                      >
                        {fmtRo(row.c.W, 2)}
                      </td>
                      <td
                        style={{ width: `${golGW}px`, minWidth: `${golGW}px`, maxWidth: `${golGW}px` }}
                        className="border-b border-slate-100 px-2 py-2 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap align-top"
                      >
                        {fmtRo(row.c.emp, 2)}
                      </td>
                      <td
                        style={{ width: `${normW}px`, minWidth: `${normW}px`, maxWidth: `${normW}px` }}
                        className="border-b border-slate-100 px-2 py-2 text-right font-mono-num text-slate-600 whitespace-nowrap align-top"
                      >
                        {isSold && row.c.V == null ? 'Vândută' : fmtRo(row.c.V, 2)}
                      </td>
                      <td
                        style={{ width: `${difW}px`, minWidth: `${difW}px`, maxWidth: `${difW}px` }}
                        className={`border-b border-slate-100 px-2 py-2 text-right font-mono-num font-semibold whitespace-nowrap align-top ${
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
                        style={{ width: `${scorW}px`, minWidth: `${scorW}px`, maxWidth: `${scorW}px` }}
                        className={`border-b border-slate-100 px-2 py-2 text-right font-mono-num font-semibold whitespace-nowrap align-top ${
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
                        style={{ width: `${stW}px`, minWidth: `${stW}px`, maxWidth: `${stW}px` }}
                        className="border-b border-slate-100 px-2 py-2 whitespace-normal break-words leading-tight align-top"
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
                    );
                  })}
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

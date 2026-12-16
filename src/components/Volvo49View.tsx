import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, FileText, RotateCcw, Truck, Upload } from 'lucide-react';
import {
  AppStorageState,
  ColumnFilterMap,
  ComputedVolvoRow,
  DriverDeptHistoryMap,
  DriverDeptMap,
  FleetTruckMap,
  GitsRecord,
  LiquidatedDriverMap,
} from '../types/fleet';
import {
  colLetter,
  computeMonthlyTruckBreakdown,
  fmtCell,
  getDriverState,
  getTruckState,
  isNonOperationalDept,
  norm,
  normalizeDeptName,
  plate,
  resolveGitsTripDept,
  swap,
  VOLVO_49_HEADERS,
} from '../utils/fleetEngine';
import {
  exportMonthlyTruckBreakdownToPdf,
  exportVolvo49ToPdf,
} from '../utils/exporters';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { ColumnFilterHeader, matchColumnFilter } from './ColumnFilterHeader';

interface Volvo49ViewProps {
  rows: ComputedVolvoRow[];
  allGits: GitsRecord[];
  periodGits?: GitsRecord[];
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  deptHistory?: DriverDeptHistoryMap;
  departments: string[];
  liquidatedDrivers: LiquidatedDriverMap;
  comunitateMinDays: number;
  disableComunitateDurationRule?: boolean;
  searchQuery: string;
  onExportExcel: (filtered: ComputedVolvoRow[]) => void;
  onGoToImport: () => void;
}

const STRING_COL_INDICES = new Set([0, 1, 2, 16, 25, 45]);
const PAGE_SIZE = 80;

const DEFAULT_WIDTHS: Record<string, number> = Object.fromEntries(
  VOLVO_49_HEADERS.map((h, i) => [
    `c${i}`,
    i === 0 || i === 1
      ? 144
      : i === 2
        ? 104
        : Math.max(94, Math.min(270, Math.round(h.length * 6.8) + 50)),
  ])
);

export const Volvo49View: React.FC<Volvo49ViewProps> = ({
  rows,
  allGits,
  periodGits,
  fleet,
  dept,
  deptHistory,
  departments,
  liquidatedDrivers,
  comunitateMinDays,
  disableComunitateDurationRule = false,
  searchQuery,
  onExportExcel,
  onGoToImport,
}) => {
  const [colFilters, setColFilters] = useState<ColumnFilterMap>({});
  const [sortColIdx, setSortColIdx] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [showMonthlyBreakdown, setShowMonthlyBreakdown] = useState(true);
  const [expandedMonthKey, setExpandedMonthKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [showAllRows, setShowAllRows] = useState(false);

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_volvo49_v3',
    { _rowNum: 36, ...DEFAULT_WIDTHS },
    36
  );
  const rowNumW = getWidth('_rowNum', 36);
  const totalVolvoTableWidth =
    rowNumW + VOLVO_49_HEADERS.reduce((sum, _, i) => sum + getWidth(`c${i}`), 0);

  const {
    getWidth: getMonthlyW,
    startResize: startMonthlyResize,
    resetWidth: resetMonthlyWidth,
  } = useResizableColumns(
    'cf_cols_volvo_monthly_v3',
    {
      luna: 120,
      total: 122,
      active: 88,
      parked: 96,
      sold: 144,
    },
    52
  );

  const volvoTruckStats = useMemo(() => {
    const buildWeights = (gitsList: GitsRecord[]) => {
      const stateForResolve: AppStorageState = {
        gits: gitsList,
        volvo: [],
        fleet,
        dept,
        deptHistory,
      };
      const pairDeptWeights = new Map<string, Record<string, number>>();
      const plateGitsDeptWeights = new Map<string, Record<string, number>>();

      const addWeight = (
        map: Map<string, Record<string, number>>,
        key: string,
        d: string,
        w: number
      ) => {
        if (!key) return;
        let rec = map.get(key);
        if (!rec) {
          rec = {};
          map.set(key, rec);
        }
        rec[d] = (rec[d] || 0) + w;
      };

      for (const g of gitsList) {
        const pl = plate(g.a);
        if (!pl) continue;
        const td = resolveGitsTripDept(
          g,
          stateForResolve,
          comunitateMinDays,
          disableComunitateDurationRule
        );
        if (isNonOperationalDept(td)) continue;
        const w = g.km > 0 ? g.km : 1;
        addWeight(plateGitsDeptWeights, pl, td, w);
        const drB = norm(g.b);
        if (drB) addWeight(pairDeptWeights, `${pl}|${drB}`, td, w);
        const drC = norm(g.c);
        if (drC) addWeight(pairDeptWeights, `${pl}|${drC}`, td, w);
      }

      return { pairDeptWeights, plateGitsDeptWeights };
    };

    const primaryWeights = buildWeights(periodGits ?? allGits);
    const fallbackWeights =
      periodGits && periodGits.length < allGits.length ? buildWeights(allGits) : primaryWeights;

    const plateDeptWeights = new Map<string, Record<string, number>>();
    for (const r of rows) {
      const pl = plate(r.r.c);
      if (!pl) continue;
      let w = plateDeptWeights.get(pl);
      if (!w) {
        w = {};
        plateDeptWeights.set(pl, w);
      }
      const km = r.r.d != null && r.r.d > 0 ? r.r.d : 1;
      const drKey = norm(swap(r.r.b));
      const pairW = drKey ? primaryWeights.pairDeptWeights.get(`${pl}|${drKey}`) : undefined;
      const plateW = primaryWeights.plateGitsDeptWeights.get(pl);
      const fallbackPairW = drKey
        ? fallbackWeights.pairDeptWeights.get(`${pl}|${drKey}`)
        : undefined;
      const fallbackPlateW = fallbackWeights.plateGitsDeptWeights.get(pl);
      const sourceW = pairW || plateW || fallbackPairW || fallbackPlateW;

      if (sourceW) {
        let totalSourceW = 0;
        for (const val of Object.values(sourceW)) totalSourceW += val;
        if (totalSourceW > 0) {
          for (const [d, val] of Object.entries(sourceW)) {
            if (val > 0) w[d] = (w[d] || 0) + (km * val) / totalSourceW;
          }
          continue;
        }
      }

      const driverAssigned = normalizeDeptName(r.c.at);
      const truckAssigned = normalizeDeptName(fleet[pl]?.d);
      const rowDept = normalizeDeptName(r.c.dep);
      const d =
        (!isNonOperationalDept(driverAssigned) ? driverAssigned : '') ||
        (!isNonOperationalDept(truckAssigned) ? truckAssigned : '') ||
        (!isNonOperationalDept(rowDept) ? rowDept : '') ||
        'EXTERN';
      w[d] = (w[d] || 0) + km;
    }

    const deptCounts: Record<string, number> = {};
    let soldCount = 0;

    for (const [pl, w] of plateDeptWeights.entries()) {
      let bestDept = 'EXTERN';
      let bestW = -1;
      for (const [d, val] of Object.entries(w)) {
        if (val > bestW) {
          bestW = val;
          bestDept = d;
        }
      }
      deptCounts[bestDept] = (deptCounts[bestDept] || 0) + 1;

      if (fleet[pl]?.vanduta) soldCount++;
    }

    return {
      total: plateDeptWeights.size,
      deptCounts,
      soldCount,
      unsoldInVolvo: plateDeptWeights.size - soldCount,
    };
  }, [
    rows,
    periodGits,
    allGits,
    fleet,
    dept,
    deptHistory,
    comunitateMinDays,
    disableComunitateDurationRule,
  ]);

  const monthlyTruckRows = useMemo(
    () =>
      computeMonthlyTruckBreakdown(
        {
          gits: allGits,
          volvo: [],
          fleet,
          dept,
          deptHistory,
        },
        comunitateMinDays,
        disableComunitateDurationRule
      ),
    [allGits, fleet, dept, deptHistory, comunitateMinDays, disableComunitateDurationRule]
  );

  const activeDeptsForDisplay = useMemo(() => {
    const list: string[] = ['EXTERN', 'INTERN', 'COMUNITATE'];
    const seen = new Set<string>(list);
    const customPresent = new Set<string>();
    for (const d of departments) {
      if (!seen.has(d) && !isNonOperationalDept(d)) customPresent.add(d);
    }
    for (const d of Object.keys(volvoTruckStats.deptCounts)) {
      if (!seen.has(d) && !isNonOperationalDept(d)) customPresent.add(d);
    }
    for (const row of monthlyTruckRows) {
      for (const d of Object.keys(row.deptCounts || {})) {
        if (!seen.has(d) && !isNonOperationalDept(d)) customPresent.add(d);
      }
    }
    return [...list, ...Array.from(customPresent).sort()];
  }, [departments, volvoTruckStats.deptCounts, monthlyTruckRows]);

  const fleetSummary = useMemo(() => {
    const startedPlates = new Set<string>();
    for (const g of allGits) {
      const pl = plate(g.a);
      if (pl) startedPlates.add(pl);
    }
    const allFleetPlates = Object.keys(fleet);
    let totalUnsold = 0;
    let totalSold = 0;
    let excludedSold = 0;
    let startedFleetCount = 0;
    let notStartedYetCount = 0;
    for (const pl of allFleetPlates) {
      const meta = fleet[pl];
      if (meta?.vanduta) {
        totalSold++;
        if (meta.exclusDinCalcul) excludedSold++;
      } else {
        totalUnsold++;
      }
      if (startedPlates.has(pl)) startedFleetCount++;
      else notStartedYetCount++;
    }
    return {
      totalFleet: allFleetPlates.length,
      totalUnsold,
      totalSold,
      excludedSold,
      startedFleetCount,
      notStartedYetCount,
    };
  }, [fleet, allGits]);

  const uniqueSets = useMemo(() => {
    const map: Record<number, string[]> = {};
    for (const idx of STRING_COL_INDICES) {
      const s = new Set<string>();
      for (const r of rows) {
        s.add(String(r.cells[idx] ?? ''));
      }
      map[idx] = Array.from(s).sort();
    }
    return map;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = norm(searchQuery);
    const out = rows.filter((row) => {
      if (q && !norm(`${row.c.name} ${row.r.c} ${row.r.b}`).includes(q)) {
        return false;
      }
      for (const [k, flt] of Object.entries(colFilters)) {
        const colIdx = Number(k.slice(1));
        const val = row.cells[colIdx] as string | number | null | undefined;
        if (!matchColumnFilter(val, flt)) return false;
      }
      return true;
    });

    if (sortColIdx !== null) {
      out.sort((a, b) => {
        const va = a.cells[sortColIdx];
        const vb = b.cells[sortColIdx];
        if (STRING_COL_INDICES.has(sortColIdx)) {
          const sa = String(va ?? '');
          const sb = String(vb ?? '');
          return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
        }
        const na = typeof va === 'number' ? va : -Infinity;
        const nb = typeof vb === 'number' ? vb : -Infinity;
        return sortDir === 'asc' ? na - nb : nb - na;
      });
    }
    return out;
  }, [rows, searchQuery, colFilters, sortColIdx, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, colFilters, sortColIdx, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleRows = useMemo(() => {
    if (showAllRows || filteredRows.length <= PAGE_SIZE) return filteredRows;
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, showAllRows, safePage]);

  const handleColFilter = (colKey: string, next: ColumnFilterMap[string] | undefined) => {
    setColFilters((prev) => {
      const copy = { ...prev };
      if (!next) delete copy[colKey];
      else copy[colKey] = next;
      return copy;
    });
  };

  const handleSort = (colKey: string) => {
    const idx = Number(colKey.slice(1));
    if (sortColIdx === idx) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColIdx(idx);
      setSortDir(STRING_COL_INDICES.has(idx) ? 'asc' : 'desc');
    }
  };

  const activeFilterCount = Object.keys(colFilters).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            Telematică (49 col.)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {filteredRows.length} din {rows.length} rânduri · roșu = lipsă asociere · galben = date incomplete
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => setColFilters({})}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Resetează filtre ({activeFilterCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onExportExcel(filteredRows)}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-slate-700" />
            <span>Export Excel (A–AW)</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportVolvo49ToPdf(filteredRows, monthlyTruckRows, activeDeptsForDisplay)
            }
            disabled={filteredRows.length === 0 && monthlyTruckRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Total Camioane Summary Strip (Volvo + CAMIOANE list) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
            <span>Total Camioane în Telematică</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
              <Truck className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-slate-900">
            {volvoTruckStats.total}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">camioane</span>
          </div>
          <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-mono-num text-slate-600">
            {volvoTruckStats.unsoldInVolvo} active · {volvoTruckStats.soldCount} vândute cu activitate
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <div className="text-xs font-semibold text-slate-600">
            Distribuție Telematică pe Flote
          </div>
          <div className="mt-2.5 grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100 pt-2.5 font-mono-num text-xs">
            {activeDeptsForDisplay.map((d, idx) => {
              const colorCls =
                d === 'EXTERN'
                  ? 'text-sky-700'
                  : d === 'INTERN'
                    ? 'text-amber-700'
                    : d === 'COMUNITATE'
                      ? 'text-emerald-700'
                      : 'text-violet-700';
              return (
                <div key={d} className={`${idx > 0 ? 'pl-2' : ''} pr-2 min-w-0`}>
                  <div className={`text-[10px] font-sans font-semibold truncate ${colorCls}`}>
                    {d === 'COMUNITATE' ? 'COMUN.' : d}
                  </div>
                  <div className="mt-0.5 text-lg font-bold text-slate-900">
                    {volvoTruckStats.deptCounts[d] || 0}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <div className="text-xs font-semibold text-slate-600">
            Listă CAMIOANE (cu prima cursă)
          </div>
          <div className="mt-1.5 font-mono-num text-2xl font-bold text-slate-900">
            {fleetSummary.startedFleetCount}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">
              din {fleetSummary.totalFleet} total
            </span>
          </div>
          <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-mono-num text-slate-600">
            {fleetSummary.totalUnsold} active · {fleetSummary.totalSold} vândute
            {fleetSummary.excludedSold > 0 ? ` (${fleetSummary.excludedSold} excluse)` : ''} · {fleetSummary.notStartedYetCount} fără cursă
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <div className="text-xs font-semibold text-slate-600">
            Ultima Lună — Curse vs. Parcare
          </div>
          {monthlyTruckRows.length > 0 ? (
            (() => {
              const latest = monthlyTruckRows[monthlyTruckRows.length - 1];
              return (
                <>
                  <div className="mt-1.5 font-mono-num text-2xl font-bold text-slate-900">
                    {latest.totalTrucks}{' '}
                    <span className="text-xs font-sans font-normal text-slate-500">
                      ({latest.shortLabel})
                    </span>
                  </div>
                  <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] font-mono-num text-slate-600">
                    {latest.activeTrucks} cu curse · {latest.parkedCount} pe parcare · {latest.soldWithTripsCount} vândute
                  </div>
                </>
              );
            })()
          ) : (
            <div className="mt-2 text-xs text-slate-400">Fără curse Foi Parcurs</div>
          )}
        </div>
      </div>

      {/* Monthly Truck Breakdown Section */}
      {monthlyTruckRows.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
          <div className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setShowMonthlyBreakdown((v) => !v)}
              aria-expanded={showMonthlyBreakdown}
              className="flex flex-1 items-center justify-between gap-2 text-left rounded-lg px-1 py-0.5 -mx-1 hover:bg-slate-50/80 transition-colors min-w-0"
            >
              <div className="min-w-0">
                <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                  Camioane pe Luni
                </h3>
                <p className="text-[11px] text-slate-500">
                  Active, vândute cu curse, flote și pe parcare
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 shrink-0">
                {showMonthlyBreakdown ? (
                  <>
                    <ChevronDown className="h-4 w-4" />
                    <span className="hidden sm:inline">Ascunde</span>
                  </>
                ) : (
                  <>
                    <ChevronRight className="h-4 w-4" />
                    <span className="hidden sm:inline">Arată ({monthlyTruckRows.length} luni)</span>
                  </>
                )}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                exportMonthlyTruckBreakdownToPdf(monthlyTruckRows, activeDeptsForDisplay)
              }
              title="Exportă Situația Camioanelor pe Luni ca PDF"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <FileText className="h-3 w-3 text-red-700" />
              <span>PDF</span>
            </button>
          </div>

          {showMonthlyBreakdown && (() => {
            const mLunaW = getMonthlyW('luna', 112);
            const mTotalW = getMonthlyW('total', 74);
            const mActiveW = getMonthlyW('active', 68);
            const mDeptWidths = activeDeptsForDisplay.map((d) => getMonthlyW(`d_${d}`, 74));
            const mParkedW = getMonthlyW('parked', 72);
            const mSoldW = getMonthlyW('sold', 88);
            const monthlyTotalW =
              mLunaW +
              mTotalW +
              mActiveW +
              mDeptWidths.reduce((s, v) => s + v, 0) +
              mParkedW +
              mSoldW;
            return (
            <div className="overflow-x-auto">
              <table
                style={{
                  width: `${monthlyTotalW}px`,
                  minWidth: `${monthlyTotalW}px`,
                  maxWidth: `${monthlyTotalW}px`,
                  tableLayout: 'fixed',
                }}
                className="border-collapse text-xs"
              >
                <colgroup>
                  <col style={{ width: `${mLunaW}px`, minWidth: `${mLunaW}px`, maxWidth: `${mLunaW}px` }} />
                  <col style={{ width: `${mTotalW}px`, minWidth: `${mTotalW}px`, maxWidth: `${mTotalW}px` }} />
                  <col style={{ width: `${mActiveW}px`, minWidth: `${mActiveW}px`, maxWidth: `${mActiveW}px` }} />
                  {activeDeptsForDisplay.map((d, i) => (
                    <col
                      key={d}
                      style={{ width: `${mDeptWidths[i]}px`, minWidth: `${mDeptWidths[i]}px`, maxWidth: `${mDeptWidths[i]}px` }}
                    />
                  ))}
                  <col style={{ width: `${mParkedW}px`, minWidth: `${mParkedW}px`, maxWidth: `${mParkedW}px` }} />
                  <col style={{ width: `${mSoldW}px`, minWidth: `${mSoldW}px`, maxWidth: `${mSoldW}px` }} />
                </colgroup>
                <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                  <tr>
                    <th
                      style={{ width: `${mLunaW}px`, minWidth: `${mLunaW}px`, maxWidth: `${mLunaW}px` }}
                      className="relative px-2.5 py-2 text-left font-semibold align-middle whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate">Lună</span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startMonthlyResize('luna', x, 120)}
                        onReset={() => resetMonthlyWidth('luna')}
                      />
                    </th>
                    <th
                      style={{ width: `${mTotalW}px`, minWidth: `${mTotalW}px`, maxWidth: `${mTotalW}px` }}
                      className="relative px-2 py-2 text-right font-semibold align-middle whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate">Total Camioane</span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startMonthlyResize('total', x, 122)}
                        onReset={() => resetMonthlyWidth('total')}
                      />
                    </th>
                    <th
                      style={{ width: `${mActiveW}px`, minWidth: `${mActiveW}px`, maxWidth: `${mActiveW}px` }}
                      className="relative px-2 py-2 text-right font-semibold align-middle whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate">Cu Curse</span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startMonthlyResize('active', x, 88)}
                        onReset={() => resetMonthlyWidth('active')}
                      />
                    </th>
                    {activeDeptsForDisplay.map((d, i) => {
                      const thColor =
                        d === 'EXTERN'
                          ? 'text-sky-800'
                          : d === 'INTERN'
                            ? 'text-amber-800'
                            : d === 'COMUNITATE'
                              ? 'text-emerald-800'
                              : 'text-violet-800';
                      const dKey = `d_${d}`;
                      const dw = mDeptWidths[i];
                      return (
                        <th
                          key={d}
                          style={{ width: `${dw}px`, minWidth: `${dw}px`, maxWidth: `${dw}px` }}
                          className={`relative px-2 py-2 text-right font-semibold align-middle whitespace-nowrap ${thColor}`}
                        >
                          <span className="block pr-2 truncate">{d}</span>
                          <ColumnResizeHandle
                            onStartResize={(x) => startMonthlyResize(dKey, x, 96)}
                            onReset={() => resetMonthlyWidth(dKey)}
                          />
                        </th>
                      );
                    })}
                    <th
                      style={{ width: `${mParkedW}px`, minWidth: `${mParkedW}px`, maxWidth: `${mParkedW}px` }}
                      className="relative px-2 py-2 text-right font-semibold text-slate-700 align-middle whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate">Pe Parcare</span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startMonthlyResize('parked', x, 96)}
                        onReset={() => resetMonthlyWidth('parked')}
                      />
                    </th>
                    <th
                      style={{ width: `${mSoldW}px`, minWidth: `${mSoldW}px`, maxWidth: `${mSoldW}px` }}
                      className="relative px-2.5 py-2 text-right font-semibold text-slate-500 align-middle whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate">Vândute (cu curse)</span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startMonthlyResize('sold', x, 144)}
                        onReset={() => resetMonthlyWidth('sold')}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono-num">
                  {monthlyTruckRows.map((m) => {
                    const hasDetails =
                      m.parkedPlates.length > 0 || m.soldActivePlates.length > 0;
                    const isExpanded = expandedMonthKey === m.monthKey;
                    const colCount = 5 + activeDeptsForDisplay.length;
                    return (
                      <React.Fragment key={m.monthKey}>
                        <tr
                          onClick={() => {
                            if (hasDetails) {
                              setExpandedMonthKey((prev) =>
                                prev === m.monthKey ? null : m.monthKey
                              );
                            }
                          }}
                          className={`hover:bg-slate-50 ${hasDetails ? 'cursor-pointer' : ''}`}
                        >
                          <td className="px-2.5 py-2 font-sans font-semibold text-slate-900 whitespace-normal break-words leading-tight">
                            <span className="inline-flex items-center gap-1.5">
                              {hasDetails && (
                                isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                )
                              )}
                              <span>{m.label}</span>
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right font-bold text-slate-900">
                            {m.totalTrucks}
                          </td>
                          <td className="px-2 py-2 text-right font-semibold text-slate-700">
                            {m.activeTrucks}
                          </td>
                          {activeDeptsForDisplay.map((d) => {
                            const tdColor =
                              d === 'EXTERN'
                                ? 'text-sky-800'
                                : d === 'INTERN'
                                  ? 'text-amber-800'
                                  : d === 'COMUNITATE'
                                    ? 'text-emerald-800'
                                    : 'text-violet-800';
                            return (
                              <td key={d} className={`px-2 py-2 text-right font-semibold ${tdColor}`}>
                                {m.deptCounts?.[d] ?? 0}
                              </td>
                            );
                          })}
                          <td className="px-2 py-2 text-right font-semibold text-slate-700">
                            {m.parkedCount}
                          </td>
                          <td className="px-2.5 py-2 text-right text-slate-500">
                            {m.soldWithTripsCount}
                          </td>
                        </tr>
                        {isExpanded && hasDetails && (
                          <tr className="bg-slate-50/80">
                            <td colSpan={colCount} className="px-4 py-2.5 font-sans text-[11px] text-slate-700 space-y-1">
                              {m.parkedPlates.length > 0 && (
                                <div>
                                  <span className="font-semibold text-slate-900">
                                    Pe parcare ({m.parkedPlates.length}):{' '}
                                  </span>
                                  <span className="font-mono-num text-slate-700">
                                    {m.parkedPlates.join(', ')}
                                  </span>
                                </div>
                              )}
                              {m.soldActivePlates.length > 0 && (
                                <div>
                                  <span className="font-semibold text-slate-900">
                                    Vândute cu curse în {m.shortLabel} ({m.soldActivePlates.length}):{' '}
                                  </span>
                                  <span className="font-mono-num text-slate-700">
                                    {m.soldActivePlates.join(', ')}
                                  </span>
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            );
          })()}
        </section>
      )}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <p className="text-sm text-slate-600">
            <span className="font-semibold">Telematică</span> este goală. Importă fișierul din tabul <span className="font-semibold">⚙ Import</span>.
          </p>
          <button
            type="button"
            onClick={onGoToImport}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            <span>Importă Excel Telematică</span>
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
          <DualScrollContainer>
            <table
              style={{
                width: `${totalVolvoTableWidth}px`,
                minWidth: `${totalVolvoTableWidth}px`,
                maxWidth: `${totalVolvoTableWidth}px`,
                tableLayout: 'fixed',
              }}
              className="border-separate border-spacing-0 text-xs font-mono-num"
            >
              <colgroup>
                <col style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px` }} />
                {VOLVO_49_HEADERS.map((_, i) => {
                  const w = getWidth(`c${i}`);
                  return (
                    <col
                      key={i}
                      style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                    />
                  );
                })}
              </colgroup>
              <thead className="sticky top-0 z-30">
                {/* Row 0: Excel column letters */}
                <tr>
                  <th
                    style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                    className="sticky z-40 border-r border-b border-slate-300 bg-slate-100 px-1 py-1 text-center font-normal text-slate-500 relative"
                  >
                    <ColumnResizeHandle
                      onStartResize={(x) => startResize('_rowNum', x, 36)}
                      onReset={() => resetWidth('_rowNum')}
                    />
                  </th>
                  {VOLVO_49_HEADERS.map((_, i) => {
                    const colKey = `c${i}`;
                    const w = getWidth(colKey);
                    return (
                      <th
                        key={i}
                        style={{
                          width: `${w}px`,
                          minWidth: `${w}px`,
                          maxWidth: `${w}px`,
                          ...(i === 0 ? { left: `${rowNumW}px` } : {}),
                        }}
                        className={`relative border-r border-b border-slate-300 bg-slate-100 px-1.5 py-1 text-center font-normal text-slate-500 ${
                          i === 0 ? 'sticky z-40' : ''
                        }`}
                      >
                        <span className="truncate block pr-1.5">{colLetter(i)}</span>
                        <ColumnResizeHandle
                          onStartResize={(x) => startResize(colKey, x)}
                          onReset={() => resetWidth(colKey)}
                        />
                      </th>
                    );
                  })}
                </tr>

                {/* Row 1: Group headers VOLVO | CALCULE | GITS | CALCULE */}
                <tr>
                  <th
                    style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                    className="sticky z-40 border-r border-b border-slate-300 bg-slate-100 px-1 py-1 text-center font-normal text-slate-500"
                  >
                    1
                  </th>
                  <td
                    colSpan={16}
                    className="border-r border-b border-slate-300 bg-slate-300 px-3 py-1 font-sans text-xs font-bold text-slate-900"
                  >
                    TELEMATICĂ
                  </td>
                  <td
                    colSpan={13}
                    className="border-r border-b border-slate-300 bg-slate-200 px-3 py-1 font-sans text-xs font-bold text-slate-800"
                  >
                    CALCULE
                  </td>
                  <td
                    colSpan={6}
                    className="border-r border-b border-slate-300 bg-slate-300 px-3 py-1 font-sans text-xs font-bold text-slate-900"
                  >
                    FOI PARCURS
                  </td>
                  <td
                    colSpan={14}
                    className="border-r border-b border-slate-300 bg-slate-200 px-3 py-1 font-sans text-xs font-bold text-slate-800"
                  >
                    CALCULE
                  </td>
                </tr>

                {/* Row 2: 49 Column Headers with Filters & Resize Handles */}
                <tr>
                  <th
                    style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                    className="sticky z-40 border-r border-b border-slate-300 bg-slate-100 px-1 py-2 text-center font-normal text-slate-500 relative"
                  >
                    2
                    <ColumnResizeHandle
                      onStartResize={(x) => startResize('_rowNum', x, 36)}
                      onReset={() => resetWidth('_rowNum')}
                    />
                  </th>
                  {VOLVO_49_HEADERS.map((h, i) => {
                    const isDarkVolvo = i < 16;
                    const isSet = STRING_COL_INDICES.has(i);
                    const colKey = `c${i}`;
                    const w = getWidth(colKey);
                    return (
                      <th
                        key={h}
                        style={{
                          width: `${w}px`,
                          minWidth: `${w}px`,
                          maxWidth: `${w}px`,
                          ...(i === 0 ? { left: `${rowNumW}px` } : {}),
                        }}
                        className={`relative border-r border-b border-slate-300 px-2 py-2 align-middle font-sans text-[11px] font-bold whitespace-nowrap ${
                          isDarkVolvo
                            ? 'bg-slate-700 text-slate-100'
                            : 'bg-slate-50 text-slate-900'
                        } ${i === 0 ? 'sticky z-40' : ''}`}
                      >
                        <div className="pr-2 min-w-0">
                          <ColumnFilterHeader
                            label={h}
                            colKey={colKey}
                            kind={isSet ? 'set' : 'range'}
                            align={isSet ? 'left' : 'right'}
                            tone={isDarkVolvo ? 'dark' : 'light'}
                            singleLine
                            uniqueValues={isSet ? uniqueSets[i] : undefined}
                            activeFilter={colFilters[colKey]}
                            onChangeFilter={handleColFilter}
                            sortKey={sortColIdx !== null ? `c${sortColIdx}` : undefined}
                            sortDir={sortDir}
                            onSort={handleSort}
                          />
                        </div>
                        <ColumnResizeHandle
                          tone={isDarkVolvo ? 'dark' : 'light'}
                          onStartResize={(x) => startResize(colKey, x)}
                          onReset={() => resetWidth(colKey)}
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rIdx) => {
                  const driverKey = norm(swap(row.r.b));
                  const isLiq = Boolean(liquidatedDrivers[driverKey]);
                  const driverMissing = getDriverState(driverKey, dept, liquidatedDrivers) === 'mis';
                  const pl = plate(row.r.c);
                  const isSold = Boolean(fleet[pl]?.vanduta);
                  const truckState = getTruckState(pl, fleet);
                  const excelRowNum = (showAllRows ? 0 : (safePage - 1) * PAGE_SIZE) + rIdx + 3;

                  return (
                    <tr key={`${row.idx}-${row.c.pl}`} className="hover:bg-slate-50">
                      <th
                        style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                        className="sticky z-20 border-r border-b border-slate-200 bg-slate-100 px-1 py-1 text-center font-normal text-slate-500"
                      >
                        {excelRowNum}
                      </th>
                      {row.cells.map((val, cIdx) => {
                        const isNum = typeof val === 'number';
                        const w = getWidth(`c${cIdx}`);
                        let cellBg = 'bg-white text-slate-900';
                        if (cIdx === 0 && isLiq) {
                          cellBg = 'bg-slate-100 text-slate-500';
                        } else if (cIdx === 0 && driverMissing) {
                          cellBg = 'bg-red-200 text-red-950 font-bold';
                        } else if (cIdx === 2 && isSold) {
                          cellBg = 'bg-slate-100 text-slate-500';
                        } else if (cIdx === 2 && truckState === 'mis') {
                          cellBg = 'bg-red-200 text-red-950 font-bold';
                        } else if (cIdx === 2 && truckState === 'inc') {
                          cellBg = 'bg-amber-200 text-amber-950 font-semibold';
                        }
                        return (
                          <td
                            key={cIdx}
                            style={{
                              width: `${w}px`,
                              minWidth: `${w}px`,
                              maxWidth: `${w}px`,
                              ...(cIdx === 0 ? { left: `${rowNumW}px` } : {}),
                            }}
                            className={`border-r border-b border-slate-200 px-1.5 py-1 align-top leading-tight ${
                              isNum
                                ? 'text-right whitespace-nowrap'
                                : 'text-left font-sans whitespace-normal break-words'
                            } ${cellBg} ${cIdx === 0 ? 'sticky z-10' : ''}`}
                          >
                            {cIdx === 2 && isSold ? `${fmtCell(val)} (Vândută)` : fmtCell(val)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DualScrollContainer>

          {filteredRows.length > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-xs text-slate-600">
              <span className="font-mono-num">
                Afișate {visibleRows.length} din {filteredRows.length} rânduri
                {!showAllRows && ` · Pagina ${safePage} din ${totalPages}`}
              </span>
              <div className="flex items-center gap-1.5">
                {!showAllRows && (
                  <>
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Înapoi</span>
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <span>Înainte</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAllRows((v) => !v)}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {showAllRows ? `Paginare (${PAGE_SIZE}/pag)` : 'Arată toate'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

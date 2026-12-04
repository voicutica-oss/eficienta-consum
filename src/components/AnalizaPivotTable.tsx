import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  RotateCcw,
} from 'lucide-react';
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
  DEFAULT_SETTINGS,
  fmtRo,
  norm,
  normalizeDeptName,
  plate,
  resolveGitsTripDept,
} from '../utils/fleetEngine';
import { exportAnalizaPivotToPdf } from '../utils/exporters';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { ColumnFilterHeader, matchColumnFilter } from './ColumnFilterHeader';
import { DualScrollContainer } from './DualScrollContainer';

interface AnalizaPivotTableProps {
  volvoRows: ComputedVolvoRow[];
  fleet: FleetTruckMap;
  liquidatedDrivers: LiquidatedDriverMap;
  departments?: string[];
  externalDeptFilter?: string;
  gits?: GitsRecord[];
  dept?: DriverDeptMap;
  deptHistory?: DriverDeptHistoryMap;
  comunitateMinDays?: number;
  periodLabel?: string;
}

interface PivotMetrics {
  economiePct: number | null;
  anticipare: number | null;
  franari100km: number | null;
  croazieraPct: number | null;
  rulareLiberaPct: number | null;
  condusKm: number;
  difVolvoGits: number | null;
  mediaPlinGits: number | null;
  mediaVolvo: number | null;
  mediaSarcinaMotor: number | null;
  mediaGolGits: number | null;
  consumNormatPonderat: number | null;
  mediaRalanti: number | null;
  scorGeneral: number | null;
  tonajMediu: number | null;
  scorPonderat: number | null;
}

interface VehiclePivotRow {
  plate: string;
  an: number | null | undefined;
  deptCamion: string;
  deptSofer: string;
  isSold: boolean;
  metrics: PivotMetrics;
}

interface DriverPivotGroup {
  driverName: string;
  vehiclesLabel: string;
  vehicles: VehiclePivotRow[];
  metrics: PivotMetrics;
}

type PivotColKey =
  | 'numeSofer'
  | 'vehicule'
  | keyof PivotMetrics;

const PIVOT_COLUMNS: {
  key: PivotColKey;
  label: string;
  kind: 'set' | 'range';
  decimals?: number;
}[] = [
  { key: 'numeSofer', label: 'NUME SOFER', kind: 'set' },
  { key: 'vehicule', label: 'Vehicule', kind: 'set' },
  { key: 'economiePct', label: 'Modul de conducere Economie (%)', kind: 'range', decimals: 2 },
  { key: 'anticipare', label: 'Anticipare și frânare', kind: 'range', decimals: 2 },
  { key: 'franari100km', label: 'FRANARI 100/KM', kind: 'range', decimals: 2 },
  { key: 'croazieraPct', label: 'Control viteză de croazieră (%)', kind: 'range', decimals: 2 },
  {
    key: 'rulareLiberaPct',
    label: 'distanță în rulare liberă (%)',
    kind: 'range',
    decimals: 2,
  },
  { key: 'condusKm', label: 'Condus (km)', kind: 'range', decimals: 0 },
  { key: 'difVolvoGits', label: 'diferenta consum volvo/gits', kind: 'range', decimals: 2 },
  { key: 'mediaPlinGits', label: 'MEDIA PONDERATA PLIN GITS', kind: 'range', decimals: 2 },
  { key: 'mediaVolvo', label: 'MEDIA PONDERATA VOLVO', kind: 'range', decimals: 2 },
  {
    key: 'mediaSarcinaMotor',
    label: 'MEDIA PONDERATA SARCINA MOTOR',
    kind: 'range',
    decimals: 2,
  },
  { key: 'mediaGolGits', label: 'MEDIA PONDERATA GOL GITS', kind: 'range', decimals: 2 },
  { key: 'consumNormatPonderat', label: 'CONSUM NORMAT PONDERAT', kind: 'range', decimals: 2 },
  { key: 'mediaRalanti', label: 'Media Ponderata Ralanti', kind: 'range', decimals: 2 },
  { key: 'scorGeneral', label: 'Scor General', kind: 'range', decimals: 1 },
  { key: 'tonajMediu', label: 'tonaj mediu', kind: 'range', decimals: 2 },
  { key: 'scorPonderat', label: 'scor ponderat', kind: 'range', decimals: 1 },
];

const DEFAULT_WIDTHS: Record<string, number> = {
  numeSofer: 124,
  vehicule: 82,
  economiePct: 86,
  anticipare: 84,
  franari100km: 80,
  croazieraPct: 88,
  rulareLiberaPct: 86,
  condusKm: 80,
  difVolvoGits: 86,
  mediaPlinGits: 88,
  mediaVolvo: 84,
  mediaSarcinaMotor: 92,
  mediaGolGits: 86,
  consumNormatPonderat: 90,
  mediaRalanti: 84,
  scorGeneral: 74,
  tonajMediu: 74,
  scorPonderat: 78,
};

function weightedAvg(
  rows: ComputedVolvoRow[],
  valGetter: (r: ComputedVolvoRow) => number | null | undefined,
  weightGetter: (r: ComputedVolvoRow) => number | null | undefined
): number | null {
  let num = 0;
  let den = 0;
  for (const row of rows) {
    const v = valGetter(row);
    const w = weightGetter(row);
    if (v != null && Number.isFinite(v) && w != null && Number.isFinite(w) && w > 0) {
      num += v * w;
      den += w;
    }
  }
  return den > 0 ? num / den : null;
}

function computePivotMetrics(rows: ComputedVolvoRow[]): PivotMetrics {
  const condusKm = rows.reduce((s, x) => s + (x.r.d ?? 0), 0);

  const mediaPlinGits = weightedAvg(
    rows,
    (x) => (x.c.full != null && x.c.full > 0 ? x.c.full : null),
    (x) => x.c.km
  );
  const mediaVolvo = weightedAvg(
    rows,
    (x) => (x.r.l != null && x.r.l > 0 ? x.r.l : null),
    (x) => x.r.d
  );
  const difVolvoGits =
    mediaPlinGits != null && mediaVolvo != null ? mediaPlinGits - mediaVolvo : null;

  const scored = rows.map((x) => x.c.sc).filter((v): v is number => v != null);
  const scorGeneral =
    scored.length > 0 ? scored.reduce((s, v) => s + v, 0) / scored.length : null;

  return {
    economiePct: weightedAvg(rows, (x) => x.r.g, (x) => x.r.d),
    anticipare: weightedAvg(rows, (x) => x.r.n, (x) => x.r.d),
    franari100km: weightedAvg(rows, (x) => x.c.Rr, (x) => x.r.d),
    croazieraPct: weightedAvg(rows, (x) => x.r.e, (x) => x.r.d),
    rulareLiberaPct: weightedAvg(rows, (x) => x.r.h, (x) => x.r.d),
    condusKm,
    difVolvoGits,
    mediaPlinGits,
    mediaVolvo,
    mediaSarcinaMotor: weightedAvg(rows, (x) => x.r.f, (x) => x.r.d),
    mediaGolGits: weightedAvg(
      rows,
      (x) => (x.c.emp != null && x.c.emp > 0 ? x.c.emp : null),
      (x) => x.c.km
    ),
    consumNormatPonderat: weightedAvg(
      rows,
      (x) => (x.c.V != null && x.c.V > 0 ? x.c.V : null),
      (x) => x.r.d
    ),
    mediaRalanti: weightedAvg(rows, (x) => x.r.k, (x) => x.r.d),
    scorGeneral,
    tonajMediu: weightedAvg(
      rows,
      (x) => (x.c.ton != null && x.c.ton > 0 ? x.c.ton : null),
      (x) => x.c.km
    ),
    scorPonderat: weightedAvg(rows, (x) => x.c.sc, (x) => x.r.d),
  };
}

function toneGoodBad(status: 'good' | 'bad' | 'neutral'): string {
  if (status === 'good') return 'bg-emerald-50/75 text-emerald-800 font-semibold';
  if (status === 'bad') return 'bg-red-50/75 text-red-800 font-semibold';
  return 'text-slate-800';
}

export const AnalizaPivotTable: React.FC<AnalizaPivotTableProps> = ({
  volvoRows,
  fleet,
  liquidatedDrivers,
  departments = [],
  externalDeptFilter,
  gits = [],
  dept = {},
  deptHistory,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  periodLabel,
}) => {
  // Exclude liquidated drivers from active parameter rows
  const activeRows = useMemo(
    () => volvoRows.filter((row) => !liquidatedDrivers[norm(row.c.name)]),
    [volvoRows, liquidatedDrivers]
  );

  // 3 distinct slicers above the table
  const [filterAn, setFilterAn] = useState<string>('ALL');
  const [filterDeptCamion, setFilterDeptCamion] = useState<string>('ALL');
  const [filterDeptSofer, setFilterDeptSofer] = useState<string>(externalDeptFilter || 'ALL');

  useEffect(() => {
    if (externalDeptFilter !== undefined) {
      setFilterDeptSofer(externalDeptFilter || 'ALL');
    }
  }, [externalDeptFilter]);

  // Column filters, sorting & expand state
  const [colFilters, setColFilters] = useState<ColumnFilterMap>({});
  const [sortKey, setSortKey] = useState<PivotColKey>('condusKm');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedDrivers, setExpandedDrivers] = useState<Set<string>>(new Set());

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_pivot_v2',
    DEFAULT_WIDTHS,
    40
  );
  const totalPivotTableWidth = PIVOT_COLUMNS.reduce((sum, c) => sum + getWidth(c.key), 0);

  const { pairTripDepts, driverTripDepts } = useMemo(() => {
    const pMap = new Map<string, Set<string>>();
    const dMap = new Map<string, Set<string>>();
    if (gits.length === 0) return { pairTripDepts: pMap, driverTripDepts: dMap };

    const fullLike: AppStorageState = {
      gits,
      volvo: [],
      fleet,
      dept,
      deptHistory,
    };

    for (const g of gits) {
      const td = resolveGitsTripDept(g, fullLike, comunitateMinDays);
      const pl = plate(g.a);
      const addDriver = (rawName: string | undefined) => {
        const dk = norm(rawName);
        if (!dk) return;
        let ds = dMap.get(dk);
        if (!ds) {
          ds = new Set<string>();
          dMap.set(dk, ds);
        }
        ds.add(td);
        if (pl) {
          const pk = `${pl}|${dk}`;
          let ps = pMap.get(pk);
          if (!ps) {
            ps = new Set<string>();
            pMap.set(pk, ps);
          }
          ps.add(td);
        }
      };
      addDriver(g.b);
      if (g.c) addDriver(g.c);
    }

    return { pairTripDepts: pMap, driverTripDepts: dMap };
  }, [gits, fleet, dept, deptHistory, comunitateMinDays]);

  const slicerOptions = useMemo(() => {
    const years = new Set<number>();
    const deptCam = new Set<string>(departments.map((d) => normalizeDeptName(d)).filter(Boolean));
    const deptSof = new Set<string>(departments.map((d) => normalizeDeptName(d)).filter(Boolean));

    for (const r of activeRows) {
      if (r.c.an != null) years.add(r.c.an);
      const z = normalizeDeptName(r.c.z);
      const at = normalizeDeptName(r.c.at);
      if (z) deptCam.add(z);
      if (at) deptSof.add(at);
    }
    for (const ds of driverTripDepts.values()) {
      for (const td of ds) deptSof.add(td);
    }

    return {
      years: Array.from(years).sort((a, b) => b - a),
      deptCam: Array.from(deptCam).sort(),
      deptSof: Array.from(deptSof).sort(),
    };
  }, [activeRows, departments, driverTripDepts]);

  const slicerFilteredRows = useMemo(() => {
    const vehFilter = colFilters['vehicule'];
    const targetCam = filterDeptCamion === 'ALL' ? 'ALL' : normalizeDeptName(filterDeptCamion);
    const targetSof = filterDeptSofer === 'ALL' ? 'ALL' : normalizeDeptName(filterDeptSofer);

    return activeRows.filter((row) => {
      if (filterAn !== 'ALL' && String(row.c.an ?? '') !== filterAn) return false;
      if (targetCam !== 'ALL' && normalizeDeptName(row.c.z) !== targetCam) return false;
      if (targetSof !== 'ALL') {
        const dk = norm(row.c.name);
        const pk = `${row.c.pl}|${dk}`;
        const pDepts = pairTripDepts.get(pk);
        const dDepts = driverTripDepts.get(dk);
        if (pDepts) {
          if (!pDepts.has(targetSof)) return false;
        } else if (dDepts) {
          if (!dDepts.has(targetSof)) return false;
        } else {
          const fallbackDept = normalizeDeptName(row.c.at || row.c.dep || row.c.z);
          if (fallbackDept !== targetSof) return false;
        }
      }
      if (vehFilter && !matchColumnFilter(row.c.pl, vehFilter)) return false;
      return true;
    });
  }, [activeRows, filterAn, filterDeptCamion, filterDeptSofer, colFilters, pairTripDepts, driverTripDepts]);

  const driverGroups = useMemo<DriverPivotGroup[]>(() => {
    const byDriver = new Map<string, ComputedVolvoRow[]>();
    for (const row of slicerFilteredRows) {
      const name = row.c.name || row.r.b || '—';
      const list = byDriver.get(name) || [];
      list.push(row);
      byDriver.set(name, list);
    }

    const groups: DriverPivotGroup[] = [];
    for (const [driverName, rows] of byDriver.entries()) {
      const byPlate = new Map<string, ComputedVolvoRow[]>();
      for (const r of rows) {
        const pl = r.c.pl || '—';
        const pList = byPlate.get(pl) || [];
        pList.push(r);
        byPlate.set(pl, pList);
      }

      const vehicles: VehiclePivotRow[] = Array.from(byPlate.entries())
        .map(([plateKey, vRows]) => ({
          plate: plateKey,
          an: vRows[0]?.c.an,
          deptCamion: vRows[0]?.c.z || '',
          deptSofer: vRows[0]?.c.at || '',
          isSold: Boolean(fleet[plateKey]?.vanduta),
          metrics: computePivotMetrics(vRows),
        }))
        .sort((a, b) => b.metrics.condusKm - a.metrics.condusKm);

      groups.push({
        driverName,
        vehiclesLabel:
          vehicles.length === 1 ? vehicles[0].plate : `${vehicles.length} vehicule`,
        vehicles,
        metrics: computePivotMetrics(rows),
      });
    }

    return groups;
  }, [slicerFilteredRows, fleet]);

  const uniqueSets = useMemo(() => {
    const drivers = new Set<string>();
    const plates = new Set<string>();
    for (const r of activeRows) {
      drivers.add(r.c.name || r.r.b || '—');
      if (r.c.pl) plates.add(r.c.pl);
    }
    return {
      numeSofer: Array.from(drivers).sort((a, b) => a.localeCompare(b)),
      vehicule: Array.from(plates).sort((a, b) => a.localeCompare(b)),
    };
  }, [activeRows]);

  const filteredAndSortedGroups = useMemo(() => {
    const list = driverGroups.filter((g) => {
      for (const [k, flt] of Object.entries(colFilters)) {
        if (k === 'vehicule') continue;
        if (k === 'numeSofer') {
          if (!matchColumnFilter(g.driverName, flt)) return false;
        } else {
          const val = g.metrics[k as keyof PivotMetrics];
          if (!matchColumnFilter(val, flt)) return false;
        }
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortKey === 'numeSofer') {
        return sortDir === 'asc'
          ? a.driverName.localeCompare(b.driverName)
          : b.driverName.localeCompare(a.driverName);
      }
      if (sortKey === 'vehicule') {
        return sortDir === 'asc'
          ? a.vehiclesLabel.localeCompare(b.vehiclesLabel)
          : b.vehiclesLabel.localeCompare(a.vehiclesLabel);
      }
      const va = a.metrics[sortKey];
      const vb = b.metrics[sortKey];
      const na = va != null ? va : -Infinity;
      const nb = vb != null ? vb : -Infinity;
      return sortDir === 'asc' ? na - nb : nb - na;
    });

    return list;
  }, [driverGroups, colFilters, sortKey, sortDir]);

  const grandTotals = useMemo(() => {
    const matchingDriverNames = new Set(filteredAndSortedGroups.map((g) => g.driverName));
    const rows = slicerFilteredRows.filter((r) =>
      matchingDriverNames.has(r.c.name || r.r.b || '—')
    );
    return computePivotMetrics(rows);
  }, [filteredAndSortedGroups, slicerFilteredRows]);

  const handleColFilter = (k: string, next: ColumnFilterMap[string] | undefined) => {
    setColFilters((prev) => {
      const copy = { ...prev };
      if (!next) delete copy[k];
      else copy[k] = next;
      return copy;
    });
  };

  const handleSort = (k: string) => {
    const key = k as PivotColKey;
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'numeSofer' || key === 'vehicule' ? 'asc' : 'desc');
    }
  };

  const toggleDriver = (driverName: string) => {
    setExpandedDrivers((prev) => {
      const next = new Set(prev);
      if (next.has(driverName)) next.delete(driverName);
      else next.add(driverName);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedDrivers(new Set(filteredAndSortedGroups.map((g) => g.driverName)));
  };

  const collapseAll = () => {
    setExpandedDrivers(new Set());
  };

  const activeColFiltersCount = Object.keys(colFilters).length;
  const hasAnyFilter =
    filterAn !== 'ALL' ||
    filterDeptCamion !== 'ALL' ||
    filterDeptSofer !== 'ALL' ||
    activeColFiltersCount > 0;

  const resetAllFilters = () => {
    setFilterAn('ALL');
    setFilterDeptCamion('ALL');
    setFilterDeptSofer('ALL');
    setColFilters({});
  };

  const renderMetricCells = (
    m: PivotMetrics,
    isChild: boolean,
    isTotalRow = false,
    isSold = false
  ) => {
    const golVsNorm =
      m.mediaGolGits != null && m.consumNormatPonderat != null
        ? m.mediaGolGits - m.consumNormatPonderat
        : null;

    const evalClass = (status: 'good' | 'bad' | 'neutral') =>
      isTotalRow ? 'text-slate-900' : toneGoodBad(status);

    const ecoStatus =
      m.economiePct == null ? 'neutral' : m.economiePct >= 80 ? 'good' : m.economiePct < 55 ? 'bad' : 'neutral';
    const antStatus =
      m.anticipare == null ? 'neutral' : m.anticipare >= 85 ? 'good' : m.anticipare < 70 ? 'bad' : 'neutral';
    const franStatus =
      m.franari100km == null ? 'neutral' : m.franari100km < 5 ? 'good' : m.franari100km >= 10 ? 'bad' : 'neutral';
    const croazStatus =
      m.croazieraPct == null ? 'neutral' : m.croazieraPct >= 85 ? 'good' : m.croazieraPct < 50 ? 'bad' : 'neutral';
    const rulareStatus =
      m.rulareLiberaPct == null ? 'neutral' : m.rulareLiberaPct >= 20 ? 'good' : m.rulareLiberaPct < 10 ? 'bad' : 'neutral';
    const difStatus =
      m.difVolvoGits == null
        ? 'neutral'
        : Math.abs(m.difVolvoGits) <= 1.5
          ? 'good'
          : Math.abs(m.difVolvoGits) >= 2.5
            ? 'bad'
            : 'neutral';
    const sarcStatus =
      m.mediaSarcinaMotor == null
        ? 'neutral'
        : m.mediaSarcinaMotor < 8
          ? 'good'
          : m.mediaSarcinaMotor >= 15
            ? 'bad'
            : 'neutral';
    const golStatus =
      golVsNorm == null ? 'neutral' : golVsNorm < -1 ? 'good' : golVsNorm > 1 ? 'bad' : 'neutral';
    const ralStatus =
      m.mediaRalanti == null ? 'neutral' : m.mediaRalanti <= 10 ? 'good' : m.mediaRalanti > 25 ? 'bad' : 'neutral';
    const scGenStatus =
      m.scorGeneral == null ? 'neutral' : m.scorGeneral >= 100 ? 'good' : m.scorGeneral < 70 ? 'bad' : 'neutral';
    const scPondStatus =
      m.scorPonderat == null ? 'neutral' : m.scorPonderat >= 100 ? 'good' : m.scorPonderat < 70 ? 'bad' : 'neutral';

    const cellStyle = (key: PivotColKey) => {
      const w = getWidth(key);
      return { width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` };
    };

    return (
      <>
        <td
          style={cellStyle('economiePct')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(ecoStatus)}`}
        >
          {fmtRo(m.economiePct, 2)}
        </td>
        <td
          style={cellStyle('anticipare')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(antStatus)}`}
        >
          {fmtRo(m.anticipare, 2)}
        </td>
        <td
          style={cellStyle('franari100km')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(franStatus)}`}
        >
          {fmtRo(m.franari100km, 2)}
        </td>
        <td
          style={cellStyle('croazieraPct')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(croazStatus)}`}
        >
          {fmtRo(m.croazieraPct, 2)}
        </td>
        <td
          style={cellStyle('rulareLiberaPct')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(rulareStatus)}`}
        >
          {fmtRo(m.rulareLiberaPct, 2)}
        </td>
        <td
          style={cellStyle('condusKm')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${
            isChild ? 'text-slate-700' : 'font-semibold text-slate-900'
          }`}
        >
          {Math.round(m.condusKm).toLocaleString('ro-RO')}
        </td>
        <td
          style={cellStyle('difVolvoGits')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(difStatus)}`}
        >
          {fmtRo(m.difVolvoGits, 2)}
        </td>
        <td
          style={cellStyle('mediaPlinGits')}
          className="border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top"
        >
          {fmtRo(m.mediaPlinGits, 2)}
        </td>
        <td
          style={cellStyle('mediaVolvo')}
          className="border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top"
        >
          {fmtRo(m.mediaVolvo, 2)}
        </td>
        <td
          style={cellStyle('mediaSarcinaMotor')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(sarcStatus)}`}
        >
          {fmtRo(m.mediaSarcinaMotor, 2)}
        </td>
        <td
          style={cellStyle('mediaGolGits')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(golStatus)}`}
        >
          {fmtRo(m.mediaGolGits, 2)}
        </td>
        <td
          style={cellStyle('consumNormatPonderat')}
          className="border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num text-slate-600 whitespace-nowrap align-top"
        >
          {isSold && m.consumNormatPonderat == null
            ? 'Vândută'
            : fmtRo(m.consumNormatPonderat, 2)}
        </td>
        <td
          style={cellStyle('mediaRalanti')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(ralStatus)}`}
        >
          {fmtRo(m.mediaRalanti, 2)}
        </td>
        <td
          style={cellStyle('scorGeneral')}
          className={`border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(scGenStatus)}`}
        >
          {fmtRo(m.scorGeneral, 1)}
        </td>
        <td
          style={cellStyle('tonajMediu')}
          className="border-b border-r border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top"
        >
          {fmtRo(m.tonajMediu, 2)}
        </td>
        <td
          style={cellStyle('scorPonderat')}
          className={`border-b border-slate-200 px-1.5 py-2 text-right font-mono-num whitespace-nowrap align-top ${evalClass(scPondStatus)}`}
        >
          {fmtRo(m.scorPonderat, 1)}
        </td>
      </>
    );
  };

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
      {/* Title & Expand/Reset toolbar */}
      <div className="border-b border-slate-100 px-5 py-3.5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
            Parametri Șoferi &amp; Vehicule
          </h3>
          <p className="text-xs text-slate-500">
            {periodLabel ? `Perioada: ${periodLabel} · ` : ''}
            {filteredAndSortedGroups.length} șoferi activi ·{' '}
            <span className="font-semibold text-emerald-700">Verde</span> = parametru bun ·{' '}
            <span className="font-semibold text-red-700">Roșu</span> = parametru depășit · Coloane redimensionabile
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
          <button
            type="button"
            onClick={expandAll}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <ChevronsUpDown className="h-3.5 w-3.5" />
            <span>Extinde tot</span>
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            <ChevronsDownUp className="h-3.5 w-3.5" />
            <span>Restrânge tot</span>
          </button>
          {hasAnyFilter && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 font-medium text-slate-800 hover:bg-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Resetează filtre</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              exportAnalizaPivotToPdf(
                filteredAndSortedGroups,
                `${periodLabel ? `Perioada: ${periodLabel} · ` : ''}${filteredAndSortedGroups.length} soferi activi`
              )
            }
            disabled={filteredAndSortedGroups.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* 3 Distinct Slicer Filters above the table */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-semibold text-slate-700">An fabricație</span>
          <select
            value={filterAn}
            onChange={(e) => setFilterAn(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-600 focus:outline-none"
          >
            <option value="ALL">Toți anii</option>
            {slicerOptions.years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-semibold text-slate-700">Departament (Camion)</span>
          <select
            value={filterDeptCamion}
            onChange={(e) => setFilterDeptCamion(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-600 focus:outline-none"
          >
            <option value="ALL">Toate departamentele</option>
            {slicerOptions.deptCam.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-semibold text-slate-700">Departament șofer</span>
          <select
            value={filterDeptSofer}
            onChange={(e) => setFilterDeptSofer(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-slate-600 focus:outline-none"
          >
            <option value="ALL">Toate departamentele</option>
            {slicerOptions.deptSof.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Expandable Pivot Table with per-column filters, color-coded parameters & resizable columns */}
      <DualScrollContainer maxHeightClass="max-h-[68vh]">
        <table
          style={{
            width: `${totalPivotTableWidth}px`,
            minWidth: `${totalPivotTableWidth}px`,
            maxWidth: `${totalPivotTableWidth}px`,
            tableLayout: 'fixed',
          }}
          className="border-separate border-spacing-0 text-left text-xs"
        >
          <colgroup>
            {PIVOT_COLUMNS.map((col) => {
              const w = getWidth(col.key);
              return (
                <col
                  key={col.key}
                  style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                />
              );
            })}
          </colgroup>
          <thead className="sticky top-0 z-30">
            <tr>
              {PIVOT_COLUMNS.map((col, idx) => {
                const isFrozenName = idx === 0;
                const isIdentity = idx <= 1;
                const w = getWidth(col.key);
                return (
                  <th
                    key={col.key}
                    style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                    className={`relative border-b border-r border-slate-300 px-1.5 py-1.5 align-top text-[11px] font-bold whitespace-normal break-words ${
                      isIdentity
                        ? 'bg-slate-200 text-slate-900'
                        : 'bg-slate-700 text-white'
                    } ${isFrozenName ? 'sticky left-0 z-40' : ''}`}
                  >
                    <div className="pr-2 min-w-0">
                      <ColumnFilterHeader
                        label={col.label}
                        colKey={col.key}
                        kind={col.kind}
                        align={idx <= 1 ? 'left' : 'right'}
                        tone={isIdentity ? 'light' : 'dark'}
                        uniqueValues={
                          col.key === 'numeSofer'
                            ? uniqueSets.numeSofer
                            : col.key === 'vehicule'
                              ? uniqueSets.vehicule
                              : undefined
                        }
                        activeFilter={colFilters[col.key]}
                        onChangeFilter={handleColFilter}
                        sortKey={sortKey}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </div>
                    <ColumnResizeHandle
                      tone={isIdentity ? 'light' : 'dark'}
                      onStartResize={(x) => startResize(col.key, x)}
                      onReset={() => resetWidth(col.key)}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {filteredAndSortedGroups.length === 0 ? (
              <tr>
                <td colSpan={18} className="px-6 py-8 text-center text-slate-400">
                  Niciun șofer nu corespunde filtrelor selectate.
                </td>
              </tr>
            ) : (
              <>
                {filteredAndSortedGroups.map((g) => {
                  const isExpanded = expandedDrivers.has(g.driverName);
                  const nameW = getWidth('numeSofer');
                  const vehW = getWidth('vehicule');
                  return (
                    <React.Fragment key={g.driverName}>
                      {/* Driver total row */}
                      <tr className="group bg-white hover:bg-slate-50">
                        <td
                          style={{ width: `${nameW}px`, minWidth: `${nameW}px`, maxWidth: `${nameW}px` }}
                          className="sticky left-0 z-20 border-b border-r border-slate-200 bg-white group-hover:bg-slate-50 px-2 py-2 font-semibold text-slate-900 whitespace-normal break-words leading-tight align-top"
                        >
                          <button
                            type="button"
                            onClick={() => toggleDriver(g.driverName)}
                            className="inline-flex items-start gap-1 text-left hover:text-slate-700 w-full min-w-0"
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? (
                              <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-700" />
                            ) : (
                              <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            )}
                            <span className="min-w-0 whitespace-normal break-words leading-tight">
                              {g.driverName}
                            </span>
                          </button>
                        </td>
                        <td
                          style={{ width: `${vehW}px`, minWidth: `${vehW}px`, maxWidth: `${vehW}px` }}
                          className="border-b border-r border-slate-200 px-1.5 py-2 font-mono-num text-slate-600 whitespace-normal break-words leading-tight align-top"
                        >
                          {g.vehiclesLabel}
                        </td>
                        {renderMetricCells(g.metrics, false, false, false)}
                      </tr>

                      {/* Expanded child vehicle rows */}
                      {isExpanded &&
                        g.vehicles.map((v) => (
                          <tr
                            key={`${g.driverName}-${v.plate}`}
                            className="bg-slate-50/70 hover:bg-slate-100/70 text-slate-700"
                          >
                            <td
                              style={{ width: `${nameW}px`, minWidth: `${nameW}px`, maxWidth: `${nameW}px` }}
                              className="sticky left-0 z-20 border-b border-r border-slate-200 bg-slate-50 pl-6 pr-2 py-1.5 text-slate-500 whitespace-normal break-words leading-tight align-top"
                            >
                              {v.deptCamion || v.deptSofer || 'Mașină'}
                              {v.an ? ` · ${v.an}` : ''}
                            </td>
                            <td
                              style={{ width: `${vehW}px`, minWidth: `${vehW}px`, maxWidth: `${vehW}px` }}
                              className="border-b border-r border-slate-200 px-1.5 py-1.5 font-mono-num font-semibold text-slate-900 whitespace-normal break-words leading-tight align-top"
                            >
                              {v.plate}
                              {v.isSold && (
                                <span className="ml-1 text-[10px] font-sans font-normal text-slate-400">
                                  (Vândută)
                                </span>
                              )}
                            </td>
                            {renderMetricCells(v.metrics, true, false, v.isSold)}
                          </tr>
                        ))}
                    </React.Fragment>
                  );
                })}

                {/* Grand Total Footer Row */}
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td
                    style={{
                      width: `${getWidth('numeSofer')}px`,
                      minWidth: `${getWidth('numeSofer')}px`,
                      maxWidth: `${getWidth('numeSofer')}px`,
                    }}
                    className="sticky left-0 z-20 border-t-2 border-r border-slate-300 bg-slate-200 px-2 py-2 whitespace-normal break-words leading-tight"
                  >
                    Total General ({filteredAndSortedGroups.length})
                  </td>
                  <td
                    style={{
                      width: `${getWidth('vehicule')}px`,
                      minWidth: `${getWidth('vehicule')}px`,
                      maxWidth: `${getWidth('vehicule')}px`,
                    }}
                    className="border-t-2 border-r border-slate-300 bg-slate-100 px-1.5 py-2 font-mono-num whitespace-nowrap"
                  >
                    —
                  </td>
                  {renderMetricCells(grandTotals, false, true, false)}
                </tr>
              </>
            )}
          </tbody>
        </table>
      </DualScrollContainer>
    </section>
  );
};

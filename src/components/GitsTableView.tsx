import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Fuel,
  List,
  Plus,
  RotateCcw,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AppStorageState,
  ColumnFilterMap,
  GitsRecord,
  TripDeptApplyScope,
} from '../types/fleet';
import {
  colLetter,
  DEFAULT_NORM_RULES,
  DEFAULT_SETTINGS,
  fmtCell,
  fmtRo,
  GITS_HEADERS,
  isNonOperationalDept,
  lookupNormForDeptOnTruck,
  norm,
  normalizeDeptName,
  parseGitsDateYmd,
  parseNum,
  plate,
  resolveDriverDeptAtDate,
  resolveGitsTripDept,
  resolveTripNormConsumption,
} from '../utils/fleetEngine';
import { exportGitsToPdf } from '../utils/exporters';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { ColumnFilterHeader, matchColumnFilter } from './ColumnFilterHeader';

interface GitsTableViewProps {
  gits: GitsRecord[];
  resolveState?: AppStorageState;
  departments?: string[];
  comunitateMinDays?: number;
  mismatchCount?: number;
  onOpenMismatchModal?: () => void;
  onUpdateTripCalcDept?: (indexOrIndices: number | number[], calcDept: string | undefined) => void;
  onUpdateTripTara?: (index: number, tara: string | undefined) => void;
  onApplyTripDeptScope?: (
    indexOrIndices: number | number[],
    targetDept: string,
    scope: TripDeptApplyScope,
    effectiveDate?: string
  ) => void;
  searchQuery: string;
  onAddTrip: (trip: GitsRecord) => void;
  onDeleteTrip: (index: number) => void;
  onExportExcel: () => void;
  onGoToImport: () => void;
}

interface PendingTripDeptScope {
  indices: number[];
  plates: string[];
  driverName: string;
  driverDept: string;
  truckDepts: string[];
  tripDateLabel: string;
  targetDept: string;
  targetNormL100: number | null;
  effectiveDate: string;
}

const GITS_KEYS: (keyof GitsRecord)[] = ['a', 'b', 'c', 'dp', 'ds', 'km', 'l', 'full', 'emp', 't', 'tara'];
const STRING_COLS = new Set<keyof GitsRecord>(['a', 'b', 'c', 'dp', 'ds', 'tara']);
const PAGE_SIZE = 100;

const DEFAULT_WIDTHS: Record<string, number> = {
  a: 132,
  b: 138,
  c: 132,
  dp: 112,
  ds: 112,
  km: 108,
  l: 124,
  full: 110,
  emp: 110,
  t: 138,
  tara: 124,
  calcDept: 168,
  act: 42,
};

export const GitsTableView: React.FC<GitsTableViewProps> = ({
  gits,
  resolveState,
  departments = [],
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  mismatchCount = 0,
  onOpenMismatchModal,
  onUpdateTripCalcDept,
  onUpdateTripTara,
  onApplyTripDeptScope,
  searchQuery,
  onAddTrip,
  onDeleteTrip,
  onExportExcel,
  onGoToImport,
}) => {
  const [colFilters, setColFilters] = useState<ColumnFilterMap>({});
  const [sortKey, setSortKey] = useState<keyof GitsRecord | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [showAddForm, setShowAddForm] = useState(false);
  const [page, setPage] = useState(1);
  const [showAll, setShowAll] = useState(false);
  const [viewMode, setViewMode] = useState<'flat' | 'grouped'>('flat');
  const [expandedDrivers, setExpandedDrivers] = useState<Record<string, boolean>>({});
  const [pendingScope, setPendingScope] = useState<PendingTripDeptScope | null>(null);
  const [editingTaraIdx, setEditingTaraIdx] = useState<number | null>(null);
  const [editingTaraVal, setEditingTaraVal] = useState('');

  const hasTaraColumn = useMemo(
    () => gits.some((row) => row.tara !== undefined),
    [gits]
  );

  const showCalcDeptCol = Boolean(resolveState && onUpdateTripCalcDept);
  const operationalDepartments = useMemo(
    () => departments.filter((d) => !isNonOperationalDept(d)),
    [departments]
  );

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_gits_v5',
    { _rowNum: 36, ...DEFAULT_WIDTHS },
    36
  );
  const rowNumW = getWidth('_rowNum', 36);
  const calcDeptW = showCalcDeptCol ? getWidth('calcDept', 168) : 0;
  const actW = getWidth('act', 40);
  const totalTableWidth =
    rowNumW + calcDeptW + actW + GITS_KEYS.reduce((sum, key) => sum + getWidth(key), 0);

  const [newTrip, setNewTrip] = useState({
    a: '',
    b: '',
    c: '',
    dp: '',
    ds: '',
    km: '',
    l: '',
    full: '',
    emp: '',
    t: '',
    tara: '',
    taraBlankComunitate: false,
    calcDept: '',
  });

  const indexedRows = useMemo(
    () => gits.map((row, originalIndex) => ({ row, originalIndex })),
    [gits]
  );

  const uniqueSets = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const k of STRING_COLS) {
      const s = new Set<string>();
      for (const g of gits) s.add(String(g[k] ?? ''));
      out[k] = Array.from(s).sort();
    }
    return out;
  }, [gits]);

  const filtered = useMemo(() => {
    const q = norm(searchQuery);
    const out = indexedRows.filter(({ row }) => {
      if (q && !norm(`${row.a} ${row.b} ${row.c} ${row.tara ?? ''}`).includes(q)) return false;
      for (const [k, flt] of Object.entries(colFilters)) {
        const val = row[k as keyof GitsRecord];
        if (!matchColumnFilter(val, flt)) return false;
      }
      return true;
    });

    if (sortKey) {
      out.sort((a, b) => {
        const va = a.row[sortKey];
        const vb = b.row[sortKey];
        if (STRING_COLS.has(sortKey)) {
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
  }, [indexedRows, searchQuery, colFilters, sortKey, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, colFilters, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleRows = useMemo(() => {
    if (showAll || filtered.length <= PAGE_SIZE) return filtered;
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, showAll, safePage]);

  const driverGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        driverKey: string;
        displayName: string;
        items: {
          row: GitsRecord;
          originalIndex: number;
          pl: string;
          tripYmd: string;
          truckDept: string;
          driverDept: string;
          hasMismatch: boolean;
          resolvedDept: string;
          resolvedNorm: number | null;
        }[];
        totalKm: number;
        totalLitri: number;
        unresolvedMismatches: number;
        plates: Set<string>;
        truckDepts: Set<string>;
        explicitDepts: Set<string>;
      }
    >();

    for (const { row, originalIndex } of filtered) {
      const dKey = norm(row.b) || '(Fără șofer)';
      const pl = plate(row.a);
      const tripYmd = parseGitsDateYmd(row.dp) || parseGitsDateYmd(row.ds) || '';
      const fl = resolveState && pl ? resolveState.fleet[pl] : undefined;
      const truckDept = normalizeDeptName(fl?.d);
      const driverDept = resolveState
        ? normalizeDeptName(
            tripYmd
              ? resolveDriverDeptAtDate(
                  row.b,
                  tripYmd,
                  resolveState.dept,
                  resolveState.deptHistory
                )
              : resolveState.dept[norm(row.b)]
          )
        : '';
      const hasMismatch =
        Boolean(driverDept) &&
        Boolean(truckDept) &&
        !isNonOperationalDept(driverDept) &&
        !isNonOperationalDept(truckDept) &&
        driverDept !== truckDept;
      const resolvedDept = resolveState
        ? resolveGitsTripDept(row, resolveState, comunitateMinDays)
        : '';
      const resolvedNorm = resolveState
        ? resolveTripNormConsumption(row, resolveState, resolvedDept)
        : null;

      let g = map.get(dKey);
      if (!g) {
        g = {
          driverKey: dKey,
          displayName: row.b.trim() || '(Fără șofer)',
          items: [],
          totalKm: 0,
          totalLitri: 0,
          unresolvedMismatches: 0,
          plates: new Set(),
          truckDepts: new Set(),
          explicitDepts: new Set(),
        };
        map.set(dKey, g);
      }

      g.items.push({
        row,
        originalIndex,
        pl,
        tripYmd,
        truckDept,
        driverDept,
        hasMismatch,
        resolvedDept,
        resolvedNorm,
      });
      g.totalKm += row.km || 0;
      g.totalLitri += row.l || 0;
      if (!row.calcDept && hasMismatch) g.unresolvedMismatches += 1;
      if (pl || row.a) g.plates.add(pl || row.a);
      if (truckDept) g.truckDepts.add(truckDept);
      if (row.calcDept) g.explicitDepts.add(row.calcDept);
    }

    const out = Array.from(map.values()).map((g) => {
      const plates = Array.from(g.plates);
      const truckDepts = Array.from(g.truckDepts);
      const explicitDepts = Array.from(g.explicitDepts);
      const allExplicitSame =
        explicitDepts.length === 1 && g.items.every((x) => x.row.calcDept === explicitDepts[0]);
      const currentDriverDept = resolveState
        ? normalizeDeptName(resolveState.dept[g.driverKey])
        : '';
      const earliestYmd = g.items
        .map((x) => x.tripYmd)
        .filter(Boolean)
        .sort()[0];
      return {
        ...g,
        indices: g.items.map((x) => x.originalIndex),
        plates,
        truckDepts,
        explicitDepts,
        uniformCalcDept: allExplicitSame ? explicitDepts[0] : '',
        currentDriverDept,
        earliestYmd: earliestYmd || new Date().toISOString().slice(0, 10),
      };
    });

    out.sort(
      (a, b) =>
        b.unresolvedMismatches - a.unresolvedMismatches ||
        b.totalKm - a.totalKm ||
        a.displayName.localeCompare(b.displayName)
    );
    return out;
  }, [filtered, resolveState, comunitateMinDays]);

  const handleColFilter = (k: string, next: ColumnFilterMap[string] | undefined) => {
    setColFilters((prev) => {
      const copy = { ...prev };
      if (!next) delete copy[k];
      else copy[k] = next;
      return copy;
    });
  };

  const handleSort = (k: string) => {
    const key = k as keyof GitsRecord;
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(STRING_COLS.has(key) ? 'asc' : 'desc');
    }
  };

  const submitAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTrip.a.trim() || !newTrip.b.trim()) return;
    const taraTrim = newTrip.tara.trim();
    const includeTaraField =
      hasTaraColumn || newTrip.taraBlankComunitate || taraTrim !== '';
    onAddTrip({
      a: newTrip.a.trim().toUpperCase(),
      b: newTrip.b.trim(),
      c: newTrip.c.trim(),
      dp: newTrip.dp.trim(),
      ds: newTrip.ds.trim(),
      km: parseNum(newTrip.km) || 0,
      l: parseNum(newTrip.l) || 0,
      full: parseNum(newTrip.full),
      emp: parseNum(newTrip.emp),
      t: parseNum(newTrip.t) || 0,
      ...(includeTaraField
        ? { tara: newTrip.taraBlankComunitate ? '' : taraTrim }
        : {}),
      ...(newTrip.calcDept ? { calcDept: newTrip.calcDept } : {}),
    });
    setNewTrip({
      a: '',
      b: '',
      c: '',
      dp: '',
      ds: '',
      km: '',
      l: '',
      full: '',
      emp: '',
      t: '',
      tara: '',
      taraBlankComunitate: false,
      calcDept: '',
    });
    setShowAddForm(false);
  };

  const activeFilterCount = Object.keys(colFilters).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            Foi Parcurs ({gits.length})
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {filtered.length} curse afișate · coloane redimensionabile
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/90 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('flat')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'flat'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>Tabel curse</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'grouped'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Grupat pe șofer ({driverGroups.length})</span>
            </button>
          </div>
          {mismatchCount > 0 && onOpenMismatchModal && (
            <button
              type="button"
              onClick={onOpenMismatchModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700" />
              <span>Șofer ≠ Camion ({mismatchCount})</span>
            </button>
          )}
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
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Adaugă cursă</span>
          </button>
          <button
            type="button"
            onClick={onExportExcel}
            disabled={gits.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-slate-700" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={() => exportGitsToPdf(filtered.map((x) => x.row))}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {showAddForm && (
        <form
          onSubmit={submitAdd}
          className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs"
        >
          <input
            required
            placeholder="Nr. înmatriculare *"
            value={newTrip.a}
            onChange={(e) => setNewTrip((p) => ({ ...p, a: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            required
            placeholder="Șofer *"
            value={newTrip.b}
            onChange={(e) => setNewTrip((p) => ({ ...p, b: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Șofer rezervă"
            value={newTrip.c}
            onChange={(e) => setNewTrip((p) => ({ ...p, c: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Data plecare"
            value={newTrip.dp}
            onChange={(e) => setNewTrip((p) => ({ ...p, dp: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Data sosire"
            value={newTrip.ds}
            onChange={(e) => setNewTrip((p) => ({ ...p, ds: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="KM parcurși"
            inputMode="decimal"
            value={newTrip.km}
            onChange={(e) => setNewTrip((p) => ({ ...p, km: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Litri consumați"
            inputMode="decimal"
            value={newTrip.l}
            onChange={(e) => setNewTrip((p) => ({ ...p, l: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Consum plin"
            inputMode="decimal"
            value={newTrip.full}
            onChange={(e) => setNewTrip((p) => ({ ...p, full: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Consum gol"
            inputMode="decimal"
            value={newTrip.emp}
            onChange={(e) => setNewTrip((p) => ({ ...p, emp: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <input
            placeholder="Tonaj"
            inputMode="decimal"
            value={newTrip.t}
            onChange={(e) => setNewTrip((p) => ({ ...p, t: e.target.value }))}
            className="rounded-md border border-slate-200 px-2.5 py-1.5"
          />
          <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-2">
            <input
              placeholder="Țară (ex: DE, IT — lasă gol pt. Comunitate)"
              value={newTrip.taraBlankComunitate ? '' : newTrip.tara}
              disabled={newTrip.taraBlankComunitate}
              onChange={(e) => setNewTrip((p) => ({ ...p, tara: e.target.value }))}
              className="flex-1 min-w-[200px] rounded-md border border-slate-200 px-2.5 py-1.5 disabled:bg-slate-100"
            />
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newTrip.taraBlankComunitate}
                onChange={(e) =>
                  setNewTrip((p) => ({
                    ...p,
                    taraBlankComunitate: e.target.checked,
                    tara: e.target.checked ? '' : p.tara,
                  }))
                }
                className="rounded border-slate-300 text-emerald-700"
              />
              <span>Țară goală = Comunitate (împărțit pe luni)</span>
            </label>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-800 transition-colors shrink-0"
            >
              Salvează
            </button>
          </div>
        </form>
      )}

      {gits.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <p className="text-sm text-slate-600">
            Foaia <span className="font-semibold">Foi Parcurs</span> este goală. Importă fișierul sau restaurează un backup din tabul <span className="font-semibold">⚙ Import</span>.
          </p>
          <button
            type="button"
            onClick={onGoToImport}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            <span>Importă Excel Foi Parcurs</span>
          </button>
        </div>
      ) : viewMode === 'grouped' ? (
        <div className="space-y-3">
          {driverGroups.length === 0 ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center text-sm text-slate-500">
              Nicio cursă nu corespunde căutării sau filtrelor curente.
            </div>
          ) : (
            driverGroups.map((group) => {
              const isExpanded = Boolean(expandedDrivers[group.driverKey]);
              return (
                <div
                  key={group.driverKey}
                  className={`rounded-2xl border bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden ${
                    group.unresolvedMismatches > 0
                      ? 'border-amber-300/90'
                      : 'border-slate-200/80'
                  }`}
                >
                  <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between bg-slate-50/60">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDrivers((prev) => ({
                          ...prev,
                          [group.driverKey]: !prev[group.driverKey],
                        }))
                      }
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                    >
                      <span className="mt-0.5 rounded-md border border-slate-200 bg-white p-1 text-slate-600 shrink-0">
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold text-slate-900">
                            {group.displayName}
                          </span>
                          {group.currentDriverDept && (
                            <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                              Șofer: {group.currentDriverDept}
                            </span>
                          )}
                          {group.unresolvedMismatches > 0 && (
                            <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                              ⚠ {group.unresolvedMismatches}{' '}
                              {group.unresolvedMismatches === 1 ? 'cursă neconfirmată' : 'curse neconfirmate'}
                            </span>
                          )}
                          {group.uniformCalcDept && (
                            <span className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                              Calcul: {group.uniformCalcDept}
                            </span>
                          )}
                          {!group.uniformCalcDept && group.explicitDepts.length > 0 && (
                            <span className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                              Mixt ({group.explicitDepts.join(', ')})
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono-num">
                          <span>
                            <strong>{group.items.length}</strong>{' '}
                            {group.items.length === 1 ? 'cursă' : 'curse'}
                          </span>
                          <span>
                            <strong>{Math.round(group.totalKm).toLocaleString('ro-RO')}</strong> km
                          </span>
                          <span>
                            <strong>{Math.round(group.totalLitri).toLocaleString('ro-RO')}</strong> L
                          </span>
                          <span className="text-slate-500">
                            Camioane: <strong className="text-slate-700">{group.plates.join(', ')}</strong>
                            {group.truckDepts.length > 0
                              ? ` (${group.truckDepts.join(', ')})`
                              : ''}
                          </span>
                        </div>
                      </div>
                    </button>

                    {showCalcDeptCol && resolveState && onUpdateTripCalcDept && (
                      <div className="flex items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                        <select
                          value={group.uniformCalcDept ? group.uniformCalcDept : '__PROMPT__'}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === '__PROMPT__') return;
                            if (val === '__AUTO__') {
                              onUpdateTripCalcDept(group.indices, undefined);
                              return;
                            }
                            if (onApplyTripDeptScope) {
                              const firstPl = group.plates[0];
                              const fl = firstPl ? resolveState.fleet[firstPl] : undefined;
                              const targetNormL100 =
                                group.plates.length === 1 && fl
                                  ? lookupNormForDeptOnTruck(
                                      fl,
                                      val,
                                      resolveState.normRules || DEFAULT_NORM_RULES,
                                      resolveState.fleet
                                    )
                                  : null;
                              setPendingScope({
                                indices: group.indices,
                                plates: group.plates,
                                driverName: group.displayName,
                                driverDept: group.currentDriverDept,
                                truckDepts: group.truckDepts,
                                tripDateLabel: `${group.items.length} curse · ${Math.round(group.totalKm).toLocaleString('ro-RO')} km`,
                                targetDept: val,
                                targetNormL100,
                                effectiveDate: group.earliestYmd,
                              });
                            } else {
                              onUpdateTripCalcDept(group.indices, val);
                            }
                          }}
                          aria-label={`Setează departament consum pentru toate cursele lui ${group.displayName}`}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-emerald-700 focus:outline-none"
                        >
                          <option value="__PROMPT__" disabled>
                            Aplică la toate ({group.items.length})...
                          </option>
                          <option value="__AUTO__">Auto (resetează toate)</option>
                          {operationalDepartments.map((dep) => (
                            <option key={dep} value={dep}>
                              Toate → {dep}
                            </option>
                          ))}
                        </select>
                        {group.uniformCalcDept && onApplyTripDeptScope && (
                          <button
                            type="button"
                            onClick={() => {
                              const val = group.uniformCalcDept;
                              if (!val) return;
                              const firstPl = group.plates[0];
                              const fl = firstPl ? resolveState.fleet[firstPl] : undefined;
                              const targetNormL100 =
                                group.plates.length === 1 && fl
                                  ? lookupNormForDeptOnTruck(
                                      fl,
                                      val,
                                      resolveState.normRules || DEFAULT_NORM_RULES,
                                      resolveState.fleet
                                    )
                                  : null;
                              setPendingScope({
                                indices: group.indices,
                                plates: group.plates,
                                driverName: group.displayName,
                                driverDept: group.currentDriverDept,
                                truckDepts: group.truckDepts,
                                tripDateLabel: `${group.items.length} curse · ${Math.round(group.totalKm).toLocaleString('ro-RO')} km`,
                                targetDept: val,
                                targetNormL100,
                                effectiveDate: group.earliestYmd,
                              });
                            }}
                            title="Alege: doar pe aceste curse sau mută camionul / șoferul"
                            className="rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="border-t border-slate-200 overflow-x-auto">
                      <table className="w-full text-xs font-mono-num border-collapse">
                        <thead className="bg-slate-100 text-[11px] font-sans text-slate-700">
                          <tr>
                            <th className="px-2.5 py-2 text-left font-bold">Camion</th>
                            <th className="px-2.5 py-2 text-left font-bold">Plecare</th>
                            <th className="px-2.5 py-2 text-left font-bold">Sosire</th>
                            <th className="px-2.5 py-2 text-right font-bold">KM</th>
                            <th className="px-2.5 py-2 text-right font-bold">Litri</th>
                            <th className="px-2.5 py-2 text-right font-bold">Plin</th>
                            <th className="px-2.5 py-2 text-right font-bold">Gol</th>
                            <th className="px-2.5 py-2 text-right font-bold">Tonaj</th>
                            <th className="px-2.5 py-2 text-left font-bold">Țară</th>
                            {showCalcDeptCol && (
                              <th className="px-2.5 py-2 text-left font-bold">
                                CONSUM / DEPT. CALCUL
                              </th>
                            )}
                            <th className="px-2 py-2 w-10" />
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((item) => {
                            const { row, originalIndex, pl, tripYmd, truckDept, driverDept, hasMismatch, resolvedDept, resolvedNorm } = item;
                            const fl = resolveState && pl ? resolveState.fleet[pl] : undefined;
                            return (
                              <tr
                                key={`${originalIndex}-${row.a}`}
                                className="border-t border-slate-100 hover:bg-slate-50"
                              >
                                <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                                  {row.a}
                                  {truckDept ? (
                                    <span className="ml-1 text-[10px] font-normal text-slate-500">
                                      ({truckDept})
                                    </span>
                                  ) : null}
                                </td>
                                <td className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap">
                                  {fmtCell(row.dp)}
                                </td>
                                <td className="px-2.5 py-1.5 text-slate-700 whitespace-nowrap">
                                  {fmtCell(row.ds)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right text-slate-800 whitespace-nowrap">
                                  {fmtCell(row.km)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right text-slate-800 whitespace-nowrap">
                                  {fmtCell(row.l)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right text-slate-700 whitespace-nowrap">
                                  {fmtCell(row.full)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right text-slate-700 whitespace-nowrap">
                                  {fmtCell(row.emp)}
                                </td>
                                <td className="px-2.5 py-1.5 text-right text-slate-700 whitespace-nowrap">
                                  {fmtCell(row.t)}
                                </td>
                                <td className="px-2.5 py-1.5 text-left font-sans whitespace-nowrap">
                                  {row.tara !== undefined ? (
                                    row.tara.trim() !== '' ? (
                                      <span className="text-slate-800 font-medium">{row.tara}</span>
                                    ) : resolvedDept === 'COMUNITATE' ? (
                                      <span className="rounded bg-violet-50 border border-violet-200 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">
                                        Gol → Comunitate
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">Gol</span>
                                    )
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                {showCalcDeptCol && resolveState && onUpdateTripCalcDept && (
                                  <td
                                    className={`p-0 font-sans ${
                                      row.calcDept
                                        ? 'bg-emerald-50/75 text-emerald-950'
                                        : hasMismatch
                                          ? 'bg-amber-50/90 text-amber-950'
                                          : ''
                                    }`}
                                  >
                                    <div className="flex items-center">
                                      <select
                                        value={row.calcDept || ''}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (!val) {
                                            onUpdateTripCalcDept(originalIndex, undefined);
                                            return;
                                          }
                                          if (onApplyTripDeptScope) {
                                            const targetNormL100 = fl
                                              ? lookupNormForDeptOnTruck(
                                                  fl,
                                                  val,
                                                  resolveState.normRules || DEFAULT_NORM_RULES,
                                                  resolveState.fleet
                                                )
                                              : null;
                                            setPendingScope({
                                              indices: [originalIndex],
                                              plates: [pl || row.a],
                                              driverName: row.b,
                                              driverDept,
                                              truckDepts: truckDept ? [truckDept] : [],
                                              tripDateLabel:
                                                row.dp || row.ds
                                                  ? `${row.dp || ''}${row.dp && row.ds ? ' → ' : ''}${row.ds || ''}`
                                                  : '',
                                              targetDept: val,
                                              targetNormL100,
                                              effectiveDate:
                                                tripYmd || new Date().toISOString().slice(0, 10),
                                            });
                                          } else {
                                            onUpdateTripCalcDept(originalIndex, val);
                                          }
                                        }}
                                        aria-label={`Departament calcul consum pentru cursa ${row.a} ${row.b}`}
                                        className="min-w-0 flex-1 bg-transparent px-2 py-1 text-[11px] font-semibold"
                                      >
                                        <option value="">
                                          Auto ({resolvedDept}
                                          {resolvedNorm != null ? ` · ${fmtRo(resolvedNorm, 1)}` : ''}
                                          {hasMismatch ? ' ⚠' : ''})
                                        </option>
                                        {operationalDepartments.map((dep) => {
                                          const depNorm = fl
                                            ? lookupNormForDeptOnTruck(
                                                fl,
                                                dep,
                                                resolveState.normRules || DEFAULT_NORM_RULES,
                                                resolveState.fleet
                                              )
                                            : null;
                                          return (
                                            <option key={dep} value={dep}>
                                              {dep}
                                              {depNorm != null ? ` · ${fmtRo(depNorm, 1)}` : ''}
                                            </option>
                                          );
                                        })}
                                      </select>
                                      {row.calcDept && onApplyTripDeptScope && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const val = row.calcDept || '';
                                            if (!val) return;
                                            const targetNormL100 = fl
                                              ? lookupNormForDeptOnTruck(
                                                  fl,
                                                  val,
                                                  resolveState.normRules || DEFAULT_NORM_RULES,
                                                  resolveState.fleet
                                                )
                                              : null;
                                            setPendingScope({
                                              indices: [originalIndex],
                                              plates: [pl || row.a],
                                              driverName: row.b,
                                              driverDept,
                                              truckDepts: truckDept ? [truckDept] : [],
                                              tripDateLabel:
                                                row.dp || row.ds
                                                  ? `${row.dp || ''}${row.dp && row.ds ? ' → ' : ''}${row.ds || ''}`
                                                  : '',
                                              targetDept: val,
                                              targetNormL100,
                                              effectiveDate:
                                                tripYmd || new Date().toISOString().slice(0, 10),
                                            });
                                          }}
                                          title="Alege: doar pe această cursă sau mută camionul / șoferul"
                                          className="mr-1 shrink-0 rounded p-1 text-emerald-700 hover:bg-emerald-100"
                                        >
                                          <ArrowRightLeft className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                )}
                                <td className="px-2 py-1 text-center">
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTrip(originalIndex)}
                                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                    title="Șterge cursa"
                                    aria-label="Șterge cursa"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
          <DualScrollContainer>
            <table
              style={{
                width: `${totalTableWidth}px`,
                minWidth: `${totalTableWidth}px`,
                maxWidth: `${totalTableWidth}px`,
                tableLayout: 'fixed',
              }}
              className="border-separate border-spacing-0 text-xs font-mono-num"
            >
              <colgroup>
                <col style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px` }} />
                {GITS_KEYS.map((key) => {
                  const w = getWidth(key);
                  return (
                    <col
                      key={key}
                      style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                    />
                  );
                })}
                {showCalcDeptCol && (
                  <col
                    style={{ width: `${calcDeptW}px`, minWidth: `${calcDeptW}px`, maxWidth: `${calcDeptW}px` }}
                  />
                )}
                <col style={{ width: `${actW}px`, minWidth: `${actW}px`, maxWidth: `${actW}px` }} />
              </colgroup>
              <thead className="sticky top-0 z-30">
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
                  {GITS_KEYS.map((key, i) => {
                    const w = getWidth(key);
                    return (
                      <th
                        key={key}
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
                          onStartResize={(x) => startResize(key, x)}
                          onReset={() => resetWidth(key)}
                        />
                      </th>
                    );
                  })}
                  {showCalcDeptCol && (
                    <th
                      style={{ width: `${calcDeptW}px`, minWidth: `${calcDeptW}px`, maxWidth: `${calcDeptW}px` }}
                      className="relative border-r border-b border-slate-300 bg-slate-100 px-1.5 py-1 text-center font-normal text-slate-500"
                    >
                      <span className="truncate block pr-1.5">{colLetter(GITS_KEYS.length)}</span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startResize('calcDept', x, 148)}
                        onReset={() => resetWidth('calcDept')}
                      />
                    </th>
                  )}
                  <th
                    style={{ width: `${actW}px`, minWidth: `${actW}px`, maxWidth: `${actW}px` }}
                    className="relative border-b border-slate-300 bg-slate-100 px-1 py-1"
                  >
                    <ColumnResizeHandle
                      onStartResize={(x) => startResize('act', x)}
                      onReset={() => resetWidth('act')}
                    />
                  </th>
                </tr>
                <tr>
                  <th
                    style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                    className="sticky z-40 border-r border-b border-slate-300 bg-slate-100 px-1 py-2 text-center font-normal text-slate-500 relative"
                  >
                    1
                    <ColumnResizeHandle
                      onStartResize={(x) => startResize('_rowNum', x, 36)}
                      onReset={() => resetWidth('_rowNum')}
                    />
                  </th>
                  {GITS_HEADERS.map((h, i) => {
                    const key = GITS_KEYS[i];
                    const isStr = STRING_COLS.has(key);
                    const w = getWidth(key);
                    return (
                      <th
                        key={h}
                        style={{
                          width: `${w}px`,
                          minWidth: `${w}px`,
                          maxWidth: `${w}px`,
                          ...(i === 0 ? { left: `${rowNumW}px` } : {}),
                        }}
                        className={`relative border-r border-b border-slate-300 bg-slate-200 px-2 py-2 align-middle font-sans text-[11px] font-bold text-slate-900 whitespace-nowrap ${
                          i === 0 ? 'sticky z-40' : ''
                        }`}
                      >
                        <div className="pr-2 min-w-0">
                          <ColumnFilterHeader
                            label={h}
                            colKey={key}
                            kind={isStr ? 'set' : 'range'}
                            align={isStr ? 'left' : 'right'}
                            singleLine
                            uniqueValues={isStr ? uniqueSets[key] : undefined}
                            activeFilter={colFilters[key]}
                            onChangeFilter={handleColFilter}
                            sortKey={sortKey ?? undefined}
                            sortDir={sortDir}
                            onSort={handleSort}
                          />
                        </div>
                        <ColumnResizeHandle
                          onStartResize={(x) => startResize(key, x)}
                          onReset={() => resetWidth(key)}
                        />
                      </th>
                    );
                  })}
                  {showCalcDeptCol && (
                    <th
                      style={{ width: `${calcDeptW}px`, minWidth: `${calcDeptW}px`, maxWidth: `${calcDeptW}px` }}
                      className="relative border-r border-b border-slate-300 bg-slate-200 px-2 py-2 align-middle text-left font-sans text-[11px] font-bold text-slate-900 whitespace-nowrap"
                    >
                      <span className="block pr-2 truncate" title="CONSUM / DEPT. CALCUL">
                        CONSUM / DEPT. CALCUL
                      </span>
                      <ColumnResizeHandle
                        onStartResize={(x) => startResize('calcDept', x, 168)}
                        onReset={() => resetWidth('calcDept')}
                      />
                    </th>
                  )}
                  <th
                    style={{ width: `${actW}px`, minWidth: `${actW}px`, maxWidth: `${actW}px` }}
                    className="relative border-b border-slate-300 bg-slate-200 px-1 py-2"
                  >
                    <ColumnResizeHandle
                      onStartResize={(x) => startResize('act', x)}
                      onReset={() => resetWidth('act')}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ row, originalIndex }, rIdx) => {
                  const excelRowNum = (showAll ? 0 : (safePage - 1) * PAGE_SIZE) + rIdx + 2;
                  const tripYmd = parseGitsDateYmd(row.dp) || parseGitsDateYmd(row.ds) || '';
                  const pl = plate(row.a);
                  const fl = resolveState ? resolveState.fleet[pl] : undefined;
                  const truckDept = normalizeDeptName(fl?.d);
                  const driverDept = resolveState
                    ? normalizeDeptName(
                        tripYmd
                          ? resolveDriverDeptAtDate(
                              row.b,
                              tripYmd,
                              resolveState.dept,
                              resolveState.deptHistory
                            )
                          : resolveState.dept[norm(row.b)]
                      )
                    : '';
                  const hasMismatch =
                    Boolean(driverDept) &&
                    Boolean(truckDept) &&
                    !isNonOperationalDept(driverDept) &&
                    !isNonOperationalDept(truckDept) &&
                    driverDept !== truckDept;
                  const resolvedDept = resolveState
                    ? resolveGitsTripDept(row, resolveState, comunitateMinDays)
                    : '';
                  const resolvedNorm = resolveState
                    ? resolveTripNormConsumption(row, resolveState, resolvedDept)
                    : null;

                  return (
                    <tr key={`${originalIndex}-${row.a}`} className="hover:bg-slate-50">
                      <th
                        style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                        className="sticky z-20 border-r border-b border-slate-200 bg-slate-100 px-1 py-1 text-center font-normal text-slate-500"
                      >
                        {excelRowNum}
                      </th>
                      {GITS_KEYS.map((key, cIdx) => {
                        const val = row[key];
                        const isNum = typeof val === 'number';
                        const w = getWidth(key);

                        if (key === 'tara') {
                          const isEditing = editingTaraIdx === originalIndex;
                          const taraStr = row.tara !== undefined ? row.tara.trim() : undefined;
                          return (
                            <td
                              key={key}
                              style={{
                                width: `${w}px`,
                                minWidth: `${w}px`,
                                maxWidth: `${w}px`,
                              }}
                              onClick={() => {
                                if (!onUpdateTripTara || isEditing) return;
                                setEditingTaraIdx(originalIndex);
                                setEditingTaraVal(row.tara ?? '');
                              }}
                              title={
                                onUpdateTripTara
                                  ? 'Click pentru a edita Țara (gol = Comunitate dacă e cursă Extern/Comunitate)'
                                  : undefined
                              }
                              className={`border-r border-b border-slate-200 px-1.5 py-1 align-top leading-tight text-left font-sans ${
                                onUpdateTripTara ? 'cursor-pointer hover:bg-slate-50' : 'bg-white'
                              } ${
                                taraStr === '' && resolvedDept === 'COMUNITATE'
                                  ? 'bg-violet-50/60'
                                  : 'bg-white'
                              }`}
                            >
                              {isEditing ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingTaraVal}
                                  placeholder="gol = Comunitate"
                                  onChange={(e) => setEditingTaraVal(e.target.value)}
                                  onBlur={() => {
                                    onUpdateTripTara?.(originalIndex, editingTaraVal.trim());
                                    setEditingTaraIdx(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      onUpdateTripTara?.(originalIndex, editingTaraVal.trim());
                                      setEditingTaraIdx(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingTaraIdx(null);
                                    }
                                  }}
                                  className="w-full rounded border border-slate-400 bg-white px-1 py-0.5 text-[11px] font-sans focus:outline-none"
                                />
                              ) : taraStr !== undefined ? (
                                taraStr !== '' ? (
                                  <span className="text-slate-800">{taraStr}</span>
                                ) : resolvedDept === 'COMUNITATE' ? (
                                  <span className="inline-block rounded bg-violet-100/80 px-1.5 py-0.5 text-[10px] font-semibold text-violet-900">
                                    Gol → Comunitate
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Gol</span>
                                )
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        }

                        return (
                          <td
                            key={key}
                            style={{
                              width: `${w}px`,
                              minWidth: `${w}px`,
                              maxWidth: `${w}px`,
                              ...(cIdx === 0 ? { left: `${rowNumW}px` } : {}),
                            }}
                            className={`border-r border-b border-slate-200 bg-white px-1.5 py-1 align-top leading-tight ${
                              isNum
                                ? 'text-right whitespace-nowrap'
                                : 'text-left font-sans whitespace-normal break-words'
                            } ${cIdx === 0 ? 'sticky z-10 font-semibold text-slate-900' : 'text-slate-800'}`}
                          >
                            {fmtCell(val)}
                          </td>
                        );
                      })}
                      {showCalcDeptCol && resolveState && onUpdateTripCalcDept && (
                        <td
                          style={{ width: `${calcDeptW}px`, minWidth: `${calcDeptW}px`, maxWidth: `${calcDeptW}px` }}
                          className={`border-r border-b border-slate-200 p-0 align-top font-sans ${
                            row.calcDept
                              ? 'bg-emerald-50/75 text-emerald-950'
                              : hasMismatch
                                ? 'bg-amber-50/90 text-amber-950'
                                : 'bg-white text-slate-700'
                          }`}
                        >
                          <div className="flex items-center">
                            <select
                              value={row.calcDept || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (!val) {
                                  onUpdateTripCalcDept(originalIndex, undefined);
                                  return;
                                }
                                if (onApplyTripDeptScope) {
                                  const targetNormL100 = fl
                                    ? lookupNormForDeptOnTruck(
                                        fl,
                                        val,
                                        resolveState.normRules || DEFAULT_NORM_RULES,
                                        resolveState.fleet
                                      )
                                    : null;
                                  setPendingScope({
                                    indices: [originalIndex],
                                    plates: [pl || row.a],
                                    driverName: row.b,
                                    driverDept,
                                    truckDepts: truckDept ? [truckDept] : [],
                                    tripDateLabel:
                                      row.dp || row.ds
                                        ? `${row.dp || ''}${row.dp && row.ds ? ' → ' : ''}${row.ds || ''}`
                                        : '',
                                    targetDept: val,
                                    targetNormL100,
                                    effectiveDate:
                                      tripYmd || new Date().toISOString().slice(0, 10),
                                  });
                                } else {
                                  onUpdateTripCalcDept(originalIndex, val);
                                }
                              }}
                              aria-label={`Departament calcul consum pentru cursa ${row.a} ${row.b}`}
                              className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-[11px] font-semibold focus:outline-2 focus:outline-slate-600"
                            >
                              <option value="">
                                Auto ({resolvedDept}
                                {resolvedNorm != null ? ` · ${fmtRo(resolvedNorm, 1)}` : ''}
                                {hasMismatch ? ' ⚠' : ''})
                              </option>
                              {operationalDepartments.map((dep) => {
                                const depNorm = fl
                                  ? lookupNormForDeptOnTruck(
                                      fl,
                                      dep,
                                      resolveState.normRules || DEFAULT_NORM_RULES,
                                      resolveState.fleet
                                    )
                                  : null;
                                return (
                                  <option key={dep} value={dep}>
                                    {dep}
                                    {depNorm != null ? ` · ${fmtRo(depNorm, 1)}` : ''}
                                  </option>
                                );
                              })}
                            </select>
                            {row.calcDept && onApplyTripDeptScope && (
                              <button
                                type="button"
                                onClick={() => {
                                  const val = row.calcDept || '';
                                  if (!val) return;
                                  const targetNormL100 = fl
                                    ? lookupNormForDeptOnTruck(
                                        fl,
                                        val,
                                        resolveState.normRules || DEFAULT_NORM_RULES,
                                        resolveState.fleet
                                      )
                                    : null;
                                  setPendingScope({
                                    indices: [originalIndex],
                                    plates: [pl || row.a],
                                    driverName: row.b,
                                    driverDept,
                                    truckDepts: truckDept ? [truckDept] : [],
                                    tripDateLabel:
                                      row.dp || row.ds
                                        ? `${row.dp || ''}${row.dp && row.ds ? ' → ' : ''}${row.ds || ''}`
                                        : '',
                                    targetDept: val,
                                    targetNormL100,
                                    effectiveDate:
                                      tripYmd || new Date().toISOString().slice(0, 10),
                                  });
                                }}
                                title="Alege: doar pe această cursă sau mută camionul / șoferul"
                                aria-label={`Opțiuni aplicare departament ${row.calcDept} pentru ${row.a}`}
                                className="mr-1 shrink-0 rounded p-1 text-emerald-700 hover:bg-emerald-100"
                              >
                                <ArrowRightLeft className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                      <td
                        style={{ width: `${actW}px`, minWidth: `${actW}px`, maxWidth: `${actW}px` }}
                        className="border-b border-slate-200 bg-white px-1 py-1 text-center"
                      >
                        <button
                          type="button"
                          onClick={() => onDeleteTrip(originalIndex)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                          title="Șterge cursa"
                          aria-label="Șterge cursa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </DualScrollContainer>

          {filtered.length > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-xs text-slate-600">
              <span className="font-mono-num">
                Afișate {visibleRows.length} din {filtered.length} curse
                {!showAll && ` · Pagina ${safePage} din ${totalPages}`}
              </span>
              <div className="flex items-center gap-1.5">
                {!showAll && (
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
                  onClick={() => setShowAll((v) => !v)}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {showAll ? `Paginare (${PAGE_SIZE}/pag)` : 'Arată toate'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {pendingScope && onApplyTripDeptScope && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/75 px-5 py-4">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Aplicare departament {pendingScope.targetDept}
                  {pendingScope.targetNormL100 != null
                    ? ` (${fmtRo(pendingScope.targetNormL100, 1)} L/100)`
                    : ''}
                </h3>
                <p className="mt-1 text-xs text-slate-600 truncate">
                  {pendingScope.plates.join(', ')} · {pendingScope.driverName}
                  {pendingScope.tripDateLabel ? ` · ${pendingScope.tripDateLabel}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingScope(null)}
                aria-label="Anulează"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                  {pendingScope.plates.length > 1 ? 'Camioane actuale' : 'Camion actual'}:{' '}
                  <strong>{pendingScope.truckDepts.join(', ') || 'Nesetat'}</strong>
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                  Șofer actual: <strong>{pendingScope.driverDept || 'Nesetat'}</strong>
                </span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    onApplyTripDeptScope(
                      pendingScope.indices,
                      pendingScope.targetDept,
                      'trip_only',
                      pendingScope.effectiveDate
                    );
                    setPendingScope(null);
                  }}
                  className="w-full rounded-xl border-2 border-emerald-500 bg-emerald-50/65 px-3.5 py-2.5 text-left hover:bg-emerald-50 transition-colors"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                    <Fuel className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                    <span>
                      {pendingScope.indices.length === 1
                        ? 'Doar pe această cursă (foaie Foi Parcurs)'
                        : `Doar pe aceste ${pendingScope.indices.length} curse (foaie Foi Parcurs)`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-emerald-900/80">
                    Camionul și șoferul rămân pe departamentele lor actuale; se recalculează doar{' '}
                    {pendingScope.indices.length === 1 ? 'această cursă' : 'aceste curse'} pe{' '}
                    {pendingScope.targetDept}.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onApplyTripDeptScope(
                      pendingScope.indices,
                      pendingScope.targetDept,
                      'move_truck',
                      pendingScope.effectiveDate
                    );
                    setPendingScope(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left hover:border-slate-300 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Truck className="h-3.5 w-3.5 text-slate-700 shrink-0" />
                    <span>
                      Mută și {pendingScope.plates.length > 1 ? 'camioanele' : 'camionul'}{' '}
                      {pendingScope.plates.join(', ')} pe {pendingScope.targetDept}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Actualizează departamentul și norma în CAMIOANE și aplică pe{' '}
                    {pendingScope.indices.length === 1 ? 'această cursă' : 'aceste curse'}.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onApplyTripDeptScope(
                      pendingScope.indices,
                      pendingScope.targetDept,
                      'move_driver',
                      pendingScope.effectiveDate
                    );
                    setPendingScope(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left hover:border-sky-300 hover:bg-sky-50/40 transition-colors"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <UserCheck className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                    <span>Mută și șoferul {pendingScope.driverName} pe {pendingScope.targetDept}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Salvează schimbarea șoferului în SOFERI cu istoric din data de mai jos și aplică pe{' '}
                    {pendingScope.indices.length === 1 ? 'această cursă' : 'aceste curse'}.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onApplyTripDeptScope(
                      pendingScope.indices,
                      pendingScope.targetDept,
                      'move_both',
                      pendingScope.effectiveDate
                    );
                    setPendingScope(null);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left hover:border-amber-300 hover:bg-amber-50/40 transition-colors"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <Users className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                    <span>
                      Mută și {pendingScope.plates.length > 1 ? 'camioanele' : 'camionul'} și șoferul pe{' '}
                      {pendingScope.targetDept}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Actualizează ambele departamente (camion + șofer cu istoric) și aplică pe{' '}
                    {pendingScope.indices.length === 1 ? 'această cursă' : 'aceste curse'}.
                  </p>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span>Dată istoric șofer (dacă muți șoferul):</span>
                </label>
                <input
                  type="date"
                  value={pendingScope.effectiveDate}
                  onChange={(e) =>
                    setPendingScope((prev) =>
                      prev ? { ...prev, effectiveDate: e.target.value } : null
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-mono-num font-semibold text-slate-900"
                />
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <button
                type="button"
                onClick={() => setPendingScope(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Anulează
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

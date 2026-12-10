import React, { useMemo, useState } from 'react';
import { Download, FileText, History, Plus, Search, Upload, Users, X } from 'lucide-react';
import {
  DriverDeptHistoryMap,
  DriverDeptMap,
  ExcludedDriverMap,
  FleetTruckMap,
  GitsRecord,
  LiquidatedDriverMap,
  QuickSaveDriverInput,
  UnregisteredDriverSuggestion,
  VolvoRawRow,
} from '../types/fleet';
import {
  colLetter,
  DEFAULT_DEPARTMENTS,
  EXCLUSION_DEPARTMENT,
  isAutoExclusionDept,
  isDeptIncludedInCharts,
  norm,
  normalizeDeptName,
  parseGitsDateMs,
  parseGitsDateYmd,
  plate,
  swap,
} from '../utils/fleetEngine';
import { exportSoferiToExcel, exportSoferiToPdf } from '../utils/exporters';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { UnregisteredDriversSuggestionCard } from './UnregisteredDriversSuggestionCard';

interface SoferiViewProps {
  dept: DriverDeptMap;
  deptHistory?: DriverDeptHistoryMap;
  fleet?: FleetTruckMap;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers: ExcludedDriverMap;
  volvo: VolvoRawRow[];
  gits?: GitsRecord[];
  statusMessage: string;
  departments: string[];
  onAddDepartment: (name: string) => void;
  onDeleteDepartment: (name: string) => void;
  onGoToImport: () => void;
  onUpdateDriverDept: (
    driverKey: string,
    department: string,
    effectiveDate?: string,
    truckUpdate?: { plateKey: string; department: string }
  ) => void;
  onDeleteDriverDeptHistory?: (driverKey: string, effectiveDate: string) => void;
  onToggleDriverLiquidated: (driverKey: string, liquidated: boolean) => void;
  onToggleDriverExcluded: (driverKey: string, excluded: boolean) => void;
  onBatchExcludeLiquidatedDrivers: (excluded: boolean) => void;
  onRenameDriver: (oldKey: string, newKey: string) => void;
  onDeleteDriver: (driverKey: string) => void;
  unregisteredDrivers?: UnregisteredDriverSuggestion[];
  onQuickSaveDriver?: (item: QuickSaveDriverInput) => void;
  onQuickSaveAllDrivers?: (items: QuickSaveDriverInput[]) => void;
  chartDepts?: Record<string, boolean>;
  onToggleDeptInCharts?: (dept: string, included: boolean) => void;
}

const COLS = [
  { key: 'nume', label: 'NUME PRENUME' },
  { key: 'dept', label: 'DEPARTAMENT' },
  { key: 'lichidat', label: 'LICHIDAT' },
  { key: 'exclus', label: 'EXCLUS DIN CALCUL' },
  { key: 'act', label: '' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  nume: 174,
  dept: 128,
  lichidat: 88,
  exclus: 144,
  act: 40,
};

export const SoferiView: React.FC<SoferiViewProps> = ({
  dept,
  deptHistory = {},
  fleet = {},
  liquidatedDrivers,
  excludedDrivers,
  volvo,
  gits = [],
  statusMessage,
  departments,
  onAddDepartment,
  onDeleteDepartment,
  onGoToImport,
  onUpdateDriverDept,
  onDeleteDriverDeptHistory,
  onToggleDriverLiquidated,
  onToggleDriverExcluded,
  onBatchExcludeLiquidatedDrivers,
  onRenameDriver,
  onDeleteDriver,
  unregisteredDrivers = [],
  onQuickSaveDriver,
  onQuickSaveAllDrivers,
  chartDepts,
  onToggleDeptInCharts,
}) => {
  const [newDriver, setNewDriver] = useState('');
  const [newDeptName, setNewDeptName] = useState('');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'active' | 'history'>('active');
  const [deptFilter, setDeptFilter] = useState<string>('EXTERN');
  const [editingDriverKey, setEditingDriverKey] = useState<string | null>(null);
  const [pendingDeptChange, setPendingDeptChange] = useState<{
    driverKey: string;
    oldDept: string;
    newDept: string;
    effectiveDate: string;
    lastPlate?: string;
    lastTruckDept?: string;
    truckMode: 'keep_separate' | 'sync_same' | 'custom';
    targetTruckDept: string;
  } | null>(null);

  const defaultDeptSet = useMemo(() => new Set<string>(DEFAULT_DEPARTMENTS), []);
  const customDepartments = useMemo(
    () => departments.filter((d) => !defaultDeptSet.has(d)),
    [departments, defaultDeptSet]
  );

  const handleCreateDepartment = () => {
    const clean = normalizeDeptName(newDeptName);
    if (!clean) return;
    onAddDepartment(clean);
    setNewDeptName('');
  };

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_soferi_v3',
    { _rowNum: 36, ...DEFAULT_WIDTHS },
    36
  );
  const rowNumW = getWidth('_rowNum', 36);
  const totalSoferiTableWidth =
    rowNumW + COLS.reduce((sum, c) => sum + getWidth(c.key), 0);

  const allDriverNames = useMemo(() => {
    const set = new Set<string>();
    Object.keys(dept).forEach((d) => set.add(d));
    Object.keys(liquidatedDrivers).forEach((d) => set.add(d));
    Object.keys(excludedDrivers).forEach((d) => set.add(d));
    return Array.from(set).sort();
  }, [dept, liquidatedDrivers, excludedDrivers]);

  const driverLastTripMap = useMemo(() => {
    const map = new Map<
      string,
      { lastDate: string; lastDateYmd?: string; lastDateMs: number; lastPlate?: string; tripCount: number }
    >();
    if (gits) {
      for (const g of gits) {
        const dr1 = norm(g.b);
        const dr2 = norm(g.c);
        const dateStr = g.ds || g.dp || '';
        if (!dateStr) continue;
        const ymd = parseGitsDateYmd(dateStr) || undefined;
        const ms = parseGitsDateMs(g.ds || g.dp) ?? 0;
        const pl = plate(g.a);

        const record = (dKey: string) => {
          if (!dKey) return;
          const cur = map.get(dKey);
          if (!cur || ms >= cur.lastDateMs) {
            map.set(dKey, {
              lastDate: dateStr,
              lastDateYmd: ymd,
              lastDateMs: ms,
              lastPlate: pl || cur?.lastPlate,
              tripCount: (cur?.tripCount || 0) + 1,
            });
          } else {
            map.set(dKey, { ...cur, tripCount: cur.tripCount + 1 });
          }
        };
        if (dr1) record(dr1);
        if (dr2) record(dr2);
      }
    }
    for (const v of volvo) {
      const dKey = norm(swap(v.b));
      const pl = plate(v.c);
      if (!dKey || !pl || map.has(dKey)) continue;
      map.set(dKey, {
        lastDate: '',
        lastDateMs: 0,
        lastPlate: pl,
        tripCount: 0,
      });
    }
    return map;
  }, [gits, volvo]);

  const { activeDrivers, liquidatedList, excludedCount, operationalActiveCount } = useMemo(() => {
    const set = new Set<string>([
      ...Object.keys(dept),
      ...Object.keys(liquidatedDrivers),
      ...Object.keys(excludedDrivers),
      ...volvo.map((r) => norm(swap(r.b))),
    ]);
    const all = Array.from(set).filter(Boolean);

    const active: string[] = [];
    const history: string[] = [];
    let excl = 0;
    let opActive = 0;
    for (const k of all) {
      const isExcl = Boolean(excludedDrivers[k] || isAutoExclusionDept(dept[k]));
      if (isExcl) excl++;
      if (liquidatedDrivers[k]) {
        history.push(k);
      } else {
        active.push(k);
        if (!isExcl) opActive++;
      }
    }

    active.sort((a, b) => Number(!dept[b]) - Number(!dept[a]) || a.localeCompare(b));
    history.sort((a, b) => a.localeCompare(b));

    return {
      activeDrivers: active,
      liquidatedList: history,
      excludedCount: excl,
      operationalActiveCount: opActive,
    };
  }, [dept, liquidatedDrivers, excludedDrivers, volvo]);

  const displayedDrivers = useMemo(() => {
    const base = viewMode === 'active' ? activeDrivers : liquidatedList;
    const q = search.trim().toLowerCase();
    return base.filter((k) => {
      const rawDept = dept[k] || '';
      const d = isAutoExclusionDept(rawDept) ? EXCLUSION_DEPARTMENT : rawDept || 'EXTERN';
      if (deptFilter === 'EXCLUS') {
        if (!excludedDrivers[k] && !isAutoExclusionDept(rawDept)) return false;
      } else if (deptFilter !== 'ALL' && d !== deptFilter) {
        return false;
      }
      if (q && !k.toLowerCase().includes(q) && !d.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [viewMode, activeDrivers, liquidatedList, search, dept, deptFilter, excludedDrivers]);

  const handleAddNew = () => {
    const nk = norm(newDriver);
    if (!nk) return;
    onRenameDriver('', nk);
    setNewDriver('');
  };

  return (
    <div className="space-y-4">

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Sheet SOFERI — Departamente Șoferi
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Șoferii bifați ca „Lichidat” ies din listele active dar rămân în totalurile istorice și în Istoric lichidați (debifarea îi readuce instant)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {statusMessage && (
            <span className="text-xs font-medium text-slate-700">{statusMessage}</span>
          )}
          <button
            type="button"
            onClick={() =>
              exportSoferiToPdf(
                displayedDrivers,
                dept,
                liquidatedDrivers,
                excludedDrivers,
                viewMode === 'active' ? 'Șoferi activi' : 'Istoric lichidați'
              )
            }
            disabled={displayedDrivers.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>Export PDF</span>
          </button>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filtru departament șoferi"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-slate-600 focus:outline-none"
          >
            {departments.map((d) => (
              <option key={d} value={d}>
                Dept: {d === 'EXTERN' ? 'EXTERN (Implicit)' : d}
              </option>
            ))}
            {!departments.includes(EXCLUSION_DEPARTMENT) && (
              <option value={EXCLUSION_DEPARTMENT}>
                Dept: EXCLUS (Excluși din calcul)
              </option>
            )}
            <option value="ALL">Toate departamentele</option>
          </select>
          <button
            type="button"
            onClick={() => exportSoferiToExcel(dept, liquidatedDrivers, excludedDrivers, displayedDrivers)}
            disabled={displayedDrivers.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={onGoToImport}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            <span>Import &amp; Backup</span>
          </button>
        </div>
      </div>

      {/* Departments Management Strip */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.035)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold text-slate-700 mr-1">Departamente (bifa = inclus în grafic):</span>
          {DEFAULT_DEPARTMENTS.map((d) => {
            const inChart = isDeptIncludedInCharts(d, chartDepts);
            return (
              <label
                key={d}
                title={inChart ? `${d}: inclus în grafice` : `${d}: exclus din grafice`}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium transition-colors ${
                  inChart
                    ? 'border-emerald-200 bg-emerald-50/70 text-slate-800'
                    : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                {onToggleDeptInCharts && (
                  <input
                    type="checkbox"
                    checked={inChart}
                    onChange={(e) => onToggleDeptInCharts(d, e.target.checked)}
                    aria-label={`${d} inclus în grafic`}
                    className="h-3 w-3 rounded border-slate-300 accent-emerald-700"
                  />
                )}
                <span className="font-semibold text-slate-800">{d}</span>
                {onToggleDeptInCharts && (
                  <span className={`text-[10px] ${inChart ? 'text-emerald-700' : 'text-slate-400'}`}>
                    {inChart ? 'în grafic' : 'exclus'}
                  </span>
                )}
              </label>
            );
          })}
          <span
            title="Orice șofer trecut pe EXCLUS este exclus automat din calcule"
            className="rounded-md border border-red-200 bg-red-50 px-2 py-0.5 font-semibold text-red-800"
          >
            {EXCLUSION_DEPARTMENT} (Exclus din calcul)
          </span>
          {customDepartments.map((d) => {
            const inChart = isDeptIncludedInCharts(d, chartDepts);
            return (
              <span
                key={d}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-semibold transition-colors ${
                  inChart
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
                }`}
              >
                {onToggleDeptInCharts && (
                  <label
                    title={inChart ? `${d}: inclus în grafice` : `${d}: exclus din grafice`}
                    className="inline-flex cursor-pointer items-center gap-1"
                  >
                    <input
                      type="checkbox"
                      checked={inChart}
                      onChange={(e) => onToggleDeptInCharts(d, e.target.checked)}
                      aria-label={`${d} inclus în grafic`}
                      className="h-3 w-3 rounded border-slate-300 accent-emerald-700"
                    />
                    <span>{d}</span>
                    <span className={`text-[10px] font-medium ${inChart ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {inChart ? 'în grafic' : 'exclus'}
                    </span>
                  </label>
                )}
                {!onToggleDeptInCharts && <span>{d}</span>}
                <button
                  type="button"
                  onClick={() => onDeleteDepartment(d)}
                  title={`Șterge departamentul ${d}`}
                  aria-label={`Șterge departamentul ${d}`}
                  className="rounded p-0.5 text-sky-700 hover:bg-sky-200/70 hover:text-red-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <input
            type="text"
            value={newDeptName}
            onChange={(e) => setNewDeptName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCreateDepartment();
              }
            }}
            placeholder="Departament nou (ex. FRIGO)"
            aria-label="Nume departament nou"
            className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            onClick={handleCreateDepartment}
            disabled={!normalizeDeptName(newDeptName)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Adaugă dept.</span>
          </button>
        </div>
      </div>

      {onQuickSaveDriver && onQuickSaveAllDrivers && unregisteredDrivers.length > 0 && (
        <UnregisteredDriversSuggestionCard
          drivers={unregisteredDrivers}
          departments={departments}
          registeredDeptMap={dept}
          onSaveDriver={onQuickSaveDriver}
          onSaveAllDrivers={onQuickSaveAllDrivers}
          contextLabel="soferi"
        />
      )}

      {/* Active vs Liquidated History Switcher + Search */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs w-fit">
            <button
              type="button"
              onClick={() => setViewMode('active')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'active'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Șoferi activi ({operationalActiveCount}/{activeDrivers.length + liquidatedList.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('history')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'history'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Istoric lichidați ({liquidatedList.length})</span>
            </button>
          </div>

          {excludedCount > 0 && (
            <span className="font-mono-num text-xs font-semibold text-red-700 whitespace-nowrap">
              {excludedCount} excluși din calcul
            </span>
          )}

          {viewMode === 'history' && liquidatedList.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => onBatchExcludeLiquidatedDrivers(true)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                Exclude lichidații din calcul
              </button>
              <button
                type="button"
                onClick={() => onBatchExcludeLiquidatedDrivers(false)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
              >
                Include lichidații
              </button>
            </div>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Scrie sau caută șofer..."
            list="soferi-view-suggestions"
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:outline-none"
          />
          <datalist id="soferi-view-suggestions">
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
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden">
        <DualScrollContainer maxHeightClass="max-h-[70vh]">
          <table
            style={{
              width: `${totalSoferiTableWidth}px`,
              minWidth: `${totalSoferiTableWidth}px`,
              maxWidth: `${totalSoferiTableWidth}px`,
              tableLayout: 'fixed',
            }}
            className="border-separate border-spacing-0 text-xs"
          >
            <colgroup>
              <col style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px` }} />
              {COLS.map((c) => {
                const w = getWidth(c.key);
                return (
                  <col
                    key={c.key}
                    style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                  />
                );
              })}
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
                {COLS.map((c, i) => {
                  const w = getWidth(c.key);
                  return (
                    <th
                      key={c.key}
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
                        onStartResize={(x) => startResize(c.key, x)}
                        onReset={() => resetWidth(c.key)}
                      />
                    </th>
                  );
                })}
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
                {COLS.map((c, i) => {
                  const w = getWidth(c.key);
                  return (
                    <th
                      key={c.key}
                      style={{
                        width: `${w}px`,
                        minWidth: `${w}px`,
                        maxWidth: `${w}px`,
                        ...(i === 0 ? { left: `${rowNumW}px` } : {}),
                      }}
                      className={`relative border-r border-b border-slate-300 bg-slate-700 px-2 py-2 align-middle text-left text-[11px] font-bold text-slate-100 whitespace-nowrap ${
                        i === 0 ? 'sticky z-40' : ''
                      } ${c.key === 'lichidat' || c.key === 'exclus' ? 'text-center' : ''}`}
                    >
                      <span className="block pr-2 truncate" title={c.label}>
                        {c.label}
                      </span>
                      <ColumnResizeHandle
                        tone="dark"
                        onStartResize={(x) => startResize(c.key, x)}
                        onReset={() => resetWidth(c.key)}
                      />
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {displayedDrivers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-400">
                    {viewMode === 'history'
                      ? 'Nu există șoferi lichidați în istoric.'
                      : 'Nu există șoferi activi.'}
                  </td>
                </tr>
              ) : (
                displayedDrivers.map((dKey, idx) => {
                  const hasEntry = dept[dKey] != null;
                  const dVal = dept[dKey] || '';
                  const isLiq = Boolean(liquidatedDrivers[dKey]);
                  const isExcluded = Boolean(excludedDrivers[dKey]) || isAutoExclusionDept(dVal);
                  const driverTransitions = deptHistory[dKey] || [];
                  const isEditingName = editingDriverKey === dKey;
                  const numeW = getWidth('nume');
                  const deptW = getWidth('dept');
                  const lichW = getWidth('lichidat');
                  const exclW = getWidth('exclus');
                  const actW = getWidth('act');
                  return (
                    <tr key={dKey} className="hover:bg-slate-50">
                      <th
                        style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                        className="sticky z-20 border-r border-b border-slate-200 bg-slate-100 px-1 py-1 text-center font-normal text-slate-500 font-mono-num"
                      >
                        {idx + 2}
                      </th>
                      <td
                        style={{ width: `${numeW}px`, minWidth: `${numeW}px`, maxWidth: `${numeW}px`, left: `${rowNumW}px` }}
                        className={`sticky z-20 border-r border-b border-slate-200 p-0 align-top ${
                          isLiq
                            ? 'bg-slate-100 text-slate-500'
                            : !hasEntry
                              ? 'bg-red-50 text-red-900 font-bold'
                              : 'bg-white text-slate-900 font-semibold'
                        }`}
                      >
                        {isEditingName ? (
                          <input
                            type="text"
                            autoFocus
                            defaultValue={dKey}
                            onBlur={(e) => {
                              setEditingDriverKey(null);
                              const nk = norm(e.target.value);
                              if (nk && nk !== dKey) onRenameDriver(dKey, nk);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              } else if (e.key === 'Escape') {
                                setEditingDriverKey(null);
                              }
                            }}
                            className="w-full bg-white px-2 py-1.5 focus:outline-2 focus:outline-slate-600"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditingDriverKey(dKey)}
                            title="Apasă pentru a redenumi șoferul"
                            className="w-full px-2 py-1.5 text-left whitespace-normal break-words leading-tight hover:bg-slate-50/70"
                          >
                            {dKey}
                          </button>
                        )}
                      </td>
                      <td
                        style={{ width: `${deptW}px`, minWidth: `${deptW}px`, maxWidth: `${deptW}px` }}
                        className={`border-r border-b border-slate-200 p-0 align-top ${
                          isLiq
                            ? 'bg-slate-50 text-slate-500'
                            : dVal
                              ? 'bg-white text-slate-900'
                              : 'bg-amber-50/90 text-amber-950'
                        }`}
                      >
                        <select
                          value={isAutoExclusionDept(dVal) ? EXCLUSION_DEPARTMENT : dVal}
                          onChange={(e) => {
                            const newDept = e.target.value;
                            if (!newDept || newDept === dVal) return;
                            const lastTrip = driverLastTripMap.get(dKey);
                            const defaultDate = lastTrip?.lastDateYmd || new Date().toISOString().slice(0, 10);
                            const lastPlate = lastTrip?.lastPlate;
                            const lastTruckDept = lastPlate ? normalizeDeptName(fleet[lastPlate]?.d) : '';
                            setPendingDeptChange({
                              driverKey: dKey,
                              oldDept: dVal,
                              newDept,
                              effectiveDate: defaultDate,
                              lastPlate,
                              lastTruckDept,
                              truckMode: 'keep_separate',
                              targetTruckDept: lastTruckDept || newDept,
                            });
                          }}
                          className="w-full bg-transparent px-2 py-1.5 font-medium focus:outline-2 focus:outline-slate-600"
                        >
                          <option value="">— Alege —</option>
                          {departments.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                          {!departments.includes(EXCLUSION_DEPARTMENT) && (
                            <option value={EXCLUSION_DEPARTMENT}>
                              EXCLUS (Exclus din calcul)
                            </option>
                          )}
                        </select>
                        {driverLastTripMap.get(dKey)?.lastDate && (
                          <div className="px-2 pb-1 text-[10px] text-slate-500 font-mono-num whitespace-normal break-words leading-tight">
                            Ultima cursă: <strong className="text-slate-700">{driverLastTripMap.get(dKey)?.lastDate}</strong>
                          </div>
                        )}
                        {driverTransitions.length > 0 && (
                          <div className="px-2 pb-1.5 space-y-0.5">
                            {driverTransitions.map((tr) => {
                              const [yy, mm, dd] = tr.effectiveDate.split('-');
                              const dateRo = yy && mm && dd ? `${dd}.${mm}.${yy}` : tr.effectiveDate;
                              return (
                                <div
                                  key={`${tr.effectiveDate}-${tr.toDept}`}
                                  className="inline-flex items-center gap-1 mr-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-mono-num text-slate-600"
                                >
                                  <span>
                                    {dateRo}: {tr.fromDept} → <strong className="text-slate-800">{tr.toDept}</strong>
                                  </span>
                                  {onDeleteDriverDeptHistory && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteDriverDeptHistory(dKey, tr.effectiveDate)}
                                      title="Șterge intrarea din istoric"
                                      aria-label={`Șterge istoricul din ${tr.effectiveDate}`}
                                      className="text-slate-400 hover:text-red-600"
                                    >
                                      <X className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td
                        style={{ width: `${lichW}px`, minWidth: `${lichW}px`, maxWidth: `${lichW}px` }}
                        className="border-r border-b border-slate-200 bg-white px-1.5 py-1.5 text-center align-top"
                      >
                        <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                          <input
                            type="checkbox"
                            checked={isLiq}
                            onChange={(e) => onToggleDriverLiquidated(dKey, e.target.checked)}
                            aria-label={`Marchează șofer ${dKey} ca lichidat`}
                            className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
                          />
                          {isLiq && (
                            <span className="text-[10px] font-semibold text-slate-600">
                              Lichidat
                            </span>
                          )}
                        </label>
                      </td>
                      <td
                        style={{ width: `${exclW}px`, minWidth: `${exclW}px`, maxWidth: `${exclW}px` }}
                        className={`border-r border-b border-slate-200 px-1.5 py-1.5 text-center align-top ${
                          isExcluded ? 'bg-red-50/70' : 'bg-white'
                        }`}
                      >
                        <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                          <input
                            type="checkbox"
                            checked={isExcluded}
                            onChange={(e) => onToggleDriverExcluded(dKey, e.target.checked)}
                            aria-label={`Exclude șofer ${dKey} din calcul`}
                            className="h-3.5 w-3.5 rounded border-slate-300 accent-red-700"
                          />
                          <span
                            className={`text-[11px] font-semibold ${
                              isExcluded ? 'text-red-700' : 'text-slate-500'
                            }`}
                          >
                            {isExcluded ? 'Exclus' : 'Inclus'}
                          </span>
                        </label>
                      </td>
                      <td
                        style={{ width: `${actW}px`, minWidth: `${actW}px`, maxWidth: `${actW}px` }}
                        className="border-b border-slate-200 bg-white px-1 py-1 text-center align-top"
                      >
                        <button
                          type="button"
                          onClick={() => onDeleteDriver(dKey)}
                          className="rounded p-1 text-red-600 hover:bg-red-50"
                          title="Șterge șofer"
                          aria-label={`Șterge șofer ${dKey}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
              {viewMode === 'active' && (
                <tr>
                  <th
                    style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                    className="sticky z-20 border-r border-b border-slate-200 bg-slate-100 px-1 py-1 text-center font-normal text-slate-500 font-mono-num"
                  >
                    {activeDrivers.length + 2}
                  </th>
                  <td
                    style={{ width: `${getWidth('nume')}px`, minWidth: `${getWidth('nume')}px`, maxWidth: `${getWidth('nume')}px`, left: `${rowNumW}px` }}
                    className="sticky z-20 border-r border-b border-slate-200 bg-slate-50 p-0"
                  >
                    <input
                      type="text"
                      value={newDriver}
                      onChange={(e) => setNewDriver(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddNew();
                        }
                      }}
                      onBlur={handleAddNew}
                      placeholder="+ șofer nou"
                      className="w-full bg-transparent px-2 py-1.5 text-slate-800 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-600"
                    />
                  </td>
                  <td className="border-r border-b border-slate-200 bg-slate-50" />
                  <td className="border-r border-b border-slate-200 bg-slate-50" />
                  <td className="border-r border-b border-slate-200 bg-slate-50" />
                  <td className="border-b border-slate-200 bg-slate-50" />
                </tr>
              )}
            </tbody>
          </table>
        </DualScrollContainer>
      </div>

      {pendingDeptChange && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              Schimbare Departament Șofer
            </h3>
            <p className="text-xs text-slate-600">
              Șofer: <strong className="text-slate-900">{pendingDeptChange.driverKey}</strong>
              <br />
              Trecere de la <span className="font-semibold text-slate-700">{pendingDeptChange.oldDept || 'Fără'}</span> la <span className="font-semibold text-emerald-700">{pendingDeptChange.newDept}</span>.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Data schimbării departamentului (YYYY-MM-DD):
              </label>
              <input
                type="date"
                value={pendingDeptChange.effectiveDate}
                onChange={(e) =>
                  setPendingDeptChange({ ...pendingDeptChange, effectiveDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Această dată va fi utilizată în istoric pentru calculul corect al curselor și rapoartelor.
              </p>
            </div>

            {pendingDeptChange.lastPlate && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2 text-xs">
                <div className="font-semibold text-slate-800">
                  Mașina asociată ({pendingDeptChange.lastPlate}
                  {pendingDeptChange.lastTruckDept ? ` · acum ${pendingDeptChange.lastTruckDept}` : ''}):
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="radio"
                      name="soferi-truck-sync"
                      checked={pendingDeptChange.truckMode === 'keep_separate'}
                      onChange={() =>
                        setPendingDeptChange({ ...pendingDeptChange, truckMode: 'keep_separate' })
                      }
                      className="accent-slate-700"
                    />
                    <span>
                      Doar șoferul (mașina rămâne{' '}
                      <strong>{pendingDeptChange.lastTruckDept || 'neschimbată'}</strong>)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="radio"
                      name="soferi-truck-sync"
                      checked={pendingDeptChange.truckMode === 'sync_same'}
                      onChange={() =>
                        setPendingDeptChange({
                          ...pendingDeptChange,
                          truckMode: 'sync_same',
                          targetTruckDept: pendingDeptChange.newDept,
                        })
                      }
                      className="accent-emerald-700"
                    />
                    <span>
                      Mută amândoi pe <strong>{pendingDeptChange.newDept}</strong>
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="radio"
                      name="soferi-truck-sync"
                      checked={pendingDeptChange.truckMode === 'custom'}
                      onChange={() =>
                        setPendingDeptChange({ ...pendingDeptChange, truckMode: 'custom' })
                      }
                      className="accent-sky-700"
                    />
                    <span>Alege separat departamentul mașinii</span>
                  </label>
                  {pendingDeptChange.truckMode === 'custom' && (
                    <select
                      value={pendingDeptChange.targetTruckDept}
                      onChange={(e) =>
                        setPendingDeptChange({
                          ...pendingDeptChange,
                          targetTruckDept: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-sky-700 focus:outline-none"
                    >
                      {departments.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                      {!departments.includes(EXCLUSION_DEPARTMENT) && (
                        <option value={EXCLUSION_DEPARTMENT}>
                          EXCLUS (Exclus din calcul)
                        </option>
                      )}
                    </select>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeptChange(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={() => {
                  const truckUpdate =
                    pendingDeptChange.lastPlate &&
                    pendingDeptChange.truckMode !== 'keep_separate'
                      ? {
                          plateKey: pendingDeptChange.lastPlate,
                          department:
                            pendingDeptChange.truckMode === 'sync_same'
                              ? pendingDeptChange.newDept
                              : pendingDeptChange.targetTruckDept,
                        }
                      : undefined;
                  onUpdateDriverDept(
                    pendingDeptChange.driverKey,
                    pendingDeptChange.newDept,
                    pendingDeptChange.effectiveDate,
                    truckUpdate
                  );
                  setPendingDeptChange(null);
                }}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Salvează Schimbarea
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { Download, FileText, History, Plus, Search, Upload, Users, X } from 'lucide-react';
import {
  DriverDeptMap,
  ExcludedDriverMap,
  LiquidatedDriverMap,
  PendingImportState,
  UnregisteredDriverSuggestion,
  VolvoRawRow,
} from '../types/fleet';
import {
  colLetter,
  DEFAULT_DEPARTMENTS,
  norm,
  normalizeDeptName,
  swap,
} from '../utils/fleetEngine';
import { exportSoferiToExcel, exportSoferiToPdf } from '../utils/exporters';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { PendingImportCard } from './PendingImportCard';
import { UnregisteredDriversSuggestionCard } from './UnregisteredDriversSuggestionCard';

interface SoferiViewProps {
  dept: DriverDeptMap;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers: ExcludedDriverMap;
  volvo: VolvoRawRow[];
  gitsCount: number;
  trucksCount: number;
  statusMessage: string;
  departments: string[];
  onAddDepartment: (name: string) => void;
  onDeleteDepartment: (name: string) => void;
  pendingImport: PendingImportState | null;
  onSelectFile: (file: File) => void;
  onTogglePendingTarget: (target: 'gits' | 'volvo' | 'camioane' | 'soferi') => void;
  onToggleTruckDiff: (plateKey: string) => void;
  onToggleDriverDiff: (driverKey: string) => void;
  onToggleAbsentTruck?: (plateKey: string) => void;
  onToggleAbsentDriver?: (driverKey: string) => void;
  onBatchDiffSelect: (
    kind: 'camioane' | 'soferi',
    action: 'all' | 'none' | 'new_only'
  ) => void;
  onConfirmImport: (mode: 'add' | 'rep') => void;
  onCancelImport: () => void;
  onUpdateDriverDept: (driverKey: string, department: string) => void;
  onToggleDriverLiquidated: (driverKey: string, liquidated: boolean) => void;
  onToggleDriverExcluded: (driverKey: string, excluded: boolean) => void;
  onBatchExcludeLiquidatedDrivers: (excluded: boolean) => void;
  onRenameDriver: (oldKey: string, newKey: string) => void;
  onDeleteDriver: (driverKey: string) => void;
  unregisteredDrivers?: UnregisteredDriverSuggestion[];
  onQuickSaveDriver?: (driverKey: string, department: string, newName?: string) => void;
  onQuickSaveAllDrivers?: (
    items: Array<{ driverKey: string; department: string; newName?: string }>
  ) => void;
}

const COLS = [
  { key: 'nume', label: 'NUME PRENUME' },
  { key: 'dept', label: 'DEPARTAMENT' },
  { key: 'lichidat', label: 'LICHIDAT' },
  { key: 'exclus', label: 'EXCLUS DIN CALCUL' },
  { key: 'act', label: '' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  nume: 240,
  dept: 170,
  lichidat: 105,
  exclus: 155,
  act: 54,
};

export const SoferiView: React.FC<SoferiViewProps> = ({
  dept,
  liquidatedDrivers,
  excludedDrivers,
  volvo,
  gitsCount,
  trucksCount,
  statusMessage,
  departments,
  onAddDepartment,
  onDeleteDepartment,
  pendingImport,
  onSelectFile,
  onTogglePendingTarget,
  onToggleTruckDiff,
  onToggleDriverDiff,
  onToggleAbsentTruck,
  onToggleAbsentDriver,
  onBatchDiffSelect,
  onConfirmImport,
  onCancelImport,
  onUpdateDriverDept,
  onToggleDriverLiquidated,
  onToggleDriverExcluded,
  onBatchExcludeLiquidatedDrivers,
  onRenameDriver,
  onDeleteDriver,
  unregisteredDrivers = [],
  onQuickSaveDriver,
  onQuickSaveAllDrivers,
}) => {
  const [newDriver, setNewDriver] = useState('');
  const [newDeptName, setNewDeptName] = useState('');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'active' | 'history'>('active');
  const [deptFilter, setDeptFilter] = useState<string>('EXTERN');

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
    'cf_cols_soferi_v1',
    DEFAULT_WIDTHS,
    50
  );

  const { activeDrivers, liquidatedList, excludedCount } = useMemo(() => {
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
    for (const k of all) {
      if (excludedDrivers[k]) excl++;
      if (liquidatedDrivers[k]) history.push(k);
      else active.push(k);
    }

    active.sort((a, b) => Number(!dept[b]) - Number(!dept[a]) || a.localeCompare(b));
    history.sort((a, b) => a.localeCompare(b));

    return { activeDrivers: active, liquidatedList: history, excludedCount: excl };
  }, [dept, liquidatedDrivers, excludedDrivers, volvo]);

  const displayedDrivers = useMemo(() => {
    const base = viewMode === 'active' ? activeDrivers : liquidatedList;
    const q = search.trim().toLowerCase();
    return base.filter((k) => {
      const d = dept[k] || 'EXTERN';
      if (deptFilter !== 'ALL' && d !== deptFilter) return false;
      if (q && !k.toLowerCase().includes(q) && !d.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [viewMode, activeDrivers, liquidatedList, search, dept, deptFilter]);

  const handleAddNew = () => {
    const nk = norm(newDriver);
    if (!nk) return;
    onRenameDriver('', nk);
    setNewDriver('');
  };

  return (
    <div className="space-y-4">
      {(pendingImport?.target === 'soferi' || pendingImport?.target === 'multi') && (
        <PendingImportCard
          pending={pendingImport}
          counts={{
            gits: gitsCount,
            volvo: volvo.length,
            camioane: trucksCount,
            soferi: Object.keys(dept).length,
          }}
          onToggleTarget={onTogglePendingTarget}
          onToggleTruckDiff={onToggleTruckDiff}
          onToggleDriverDiff={onToggleDriverDiff}
          onToggleAbsentTruck={onToggleAbsentTruck}
          onToggleAbsentDriver={onToggleAbsentDriver}
          onBatchDiffSelect={onBatchDiffSelect}
          onConfirm={onConfirmImport}
          onCancel={onCancelImport}
        />
      )}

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
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors whitespace-nowrap">
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            <span>Importă Excel</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onSelectFile(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {/* Departments Management Strip */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.035)] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold text-slate-700 mr-1">Departamente:</span>
          {DEFAULT_DEPARTMENTS.map((d) => (
            <span
              key={d}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700"
            >
              {d}
            </span>
          ))}
          {customDepartments.map((d) => (
            <span
              key={d}
              className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-900"
            >
              <span>{d}</span>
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
          ))}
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
              <span>Șoferi activi ({activeDrivers.length})</span>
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
            <span className="font-mono-num text-xs font-semibold text-red-700">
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
            placeholder="Caută șofer sau dept..."
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:outline-none"
          />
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
          <table className="w-max min-w-full table-fixed border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 z-30">
              <tr>
                <th className="sticky left-0 z-40 w-[40px] min-w-[40px] border-r border-b border-slate-300 bg-slate-100 px-2 py-1 text-center font-normal text-slate-500" />
                {COLS.map((c, i) => {
                  const w = getWidth(c.key);
                  return (
                    <th
                      key={c.key}
                      style={{ width: `${w}px`, minWidth: `${w}px` }}
                      className={`border-r border-b border-slate-300 bg-slate-100 px-2 py-1 text-center font-normal text-slate-500 ${
                        i === 0 ? 'sticky left-[40px] z-40' : ''
                      }`}
                    >
                      {colLetter(i)}
                    </th>
                  );
                })}
              </tr>
              <tr>
                <th className="sticky left-0 z-40 w-[40px] min-w-[40px] border-r border-b border-slate-300 bg-slate-100 px-2 py-2 text-center font-normal text-slate-500">
                  1
                </th>
                {COLS.map((c, i) => {
                  const w = getWidth(c.key);
                  return (
                    <th
                      key={c.key}
                      style={{ width: `${w}px`, minWidth: `${w}px` }}
                      className={`relative border-r border-b border-slate-300 bg-slate-700 px-3 py-2 text-left font-bold text-slate-100 whitespace-nowrap ${
                        i === 0 ? 'sticky left-[40px] z-40' : ''
                      } ${c.key === 'lichidat' || c.key === 'exclus' ? 'text-center' : ''}`}
                    >
                      <span className="truncate block pr-2">{c.label}</span>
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
                  const isExcluded = Boolean(excludedDrivers[dKey]);
                  return (
                    <tr key={dKey} className="hover:bg-slate-50">
                      <th className="sticky left-0 z-20 w-[40px] min-w-[40px] border-r border-b border-slate-200 bg-slate-100 px-2 py-1 text-center font-normal text-slate-500 font-mono-num">
                        {idx + 2}
                      </th>
                      <td
                        style={{ width: `${getWidth('nume')}px`, minWidth: `${getWidth('nume')}px` }}
                        className={`sticky left-[40px] z-20 border-r border-b border-slate-200 p-0 ${
                          isLiq
                            ? 'bg-slate-100 text-slate-500'
                            : !hasEntry
                              ? 'bg-red-50 text-red-900 font-bold'
                              : 'bg-white text-slate-900 font-semibold'
                        }`}
                      >
                        <input
                          type="text"
                          defaultValue={dKey}
                          onBlur={(e) => {
                            const nk = norm(e.target.value);
                            if (nk && nk !== dKey) onRenameDriver(dKey, nk);
                          }}
                          className="w-full bg-transparent px-3 py-2 focus:outline-2 focus:outline-slate-600"
                        />
                      </td>
                      <td
                        style={{ width: `${getWidth('dept')}px` }}
                        className={`border-r border-b border-slate-200 p-0 ${
                          isLiq
                            ? 'bg-slate-50 text-slate-500'
                            : dVal
                              ? 'bg-white text-slate-900'
                              : 'bg-amber-50/90 text-amber-950'
                        }`}
                      >
                        <select
                          value={dVal}
                          onChange={(e) => onUpdateDriverDept(dKey, e.target.value)}
                          className="w-full bg-transparent px-3 py-1.5 font-medium focus:outline-2 focus:outline-slate-600"
                        >
                          <option value="">— Alege —</option>
                          {departments.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td
                        style={{ width: `${getWidth('lichidat')}px` }}
                        className="border-r border-b border-slate-200 bg-white px-2 py-1 text-center"
                      >
                        <label className="inline-flex cursor-pointer items-center justify-center gap-1.5">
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
                        style={{ width: `${getWidth('exclus')}px` }}
                        className={`border-r border-b border-slate-200 px-2 py-1 text-center ${
                          isExcluded ? 'bg-red-50/70' : 'bg-white'
                        }`}
                      >
                        <label className="inline-flex cursor-pointer items-center justify-center gap-1.5">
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
                        style={{ width: `${getWidth('act')}px` }}
                        className="border-b border-slate-200 bg-white px-2 py-1 text-center"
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
                  <th className="sticky left-0 z-20 w-[40px] min-w-[40px] border-r border-b border-slate-200 bg-slate-100 px-2 py-1 text-center font-normal text-slate-500 font-mono-num">
                    {activeDrivers.length + 2}
                  </th>
                  <td
                    style={{ width: `${getWidth('nume')}px`, minWidth: `${getWidth('nume')}px` }}
                    className="sticky left-[40px] z-20 border-r border-b border-slate-200 bg-slate-50 p-0"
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
                      placeholder="+ șofer nou (NUME PRENUME)"
                      className="w-full bg-transparent px-3 py-1.5 text-slate-800 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-600"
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
    </div>
  );
};

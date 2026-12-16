import React, { useMemo, useRef, useState } from 'react';
import { Download, Eye, EyeOff, FileText, Search, Upload } from 'lucide-react';
import { MonthMultiSelect } from './MonthMultiSelect';
import { ChartMinKmControl } from './ChartMinKmControl';
import {
  Analiza2Pair,
  Analiza2RowItem,
  DriverDeptMap,
  QuickSaveDriverInput,
  RowStatus,
  UnregisteredDriverSuggestion,
} from '../types/fleet';
import { computeExcessLiters, fmtRo } from '../utils/fleetEngine';
import { exportAnaliza2SingleTableToPdf } from '../utils/exporters';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { StatusText } from './StatusText';
import { UnregisteredDriversSuggestionCard } from './UnregisteredDriversSuggestionCard';

interface Analiza2RankingsViewProps {
  pairs: Analiza2Pair[];
  departments: string[];
  deptFilter: string;
  onChangeDeptFilter: (dept: string) => void;
  truckDeptFilter?: string;
  onChangeTruckDeptFilter?: (dept: string) => void;
  availableMonths: { key: string; label: string }[];
  selectedMonths: string[];
  onChangeMonths: (months: string[]) => void;
  include2025?: boolean;
  onToggleInclude2025?: (next: boolean) => void;
  activeMonthCount?: number;
  minKmAnaliza2: number;
  autoMinKmAnaliza2?: number;
  isCustomMinKmAnaliza2?: boolean;
  onChangeMinKmAnaliza2: (val: number) => void;
  onResetMinKmAnaliza2?: () => void;
  hideCharts: boolean;
  onToggleHideCharts: () => void;
  hasVolvoData: boolean;
  overLimitThreshold?: number;
  onExportExcel: () => void;
  onExportPdf: (chartsContainer?: HTMLElement | null) => Promise<void> | void;
  onGoToImport: () => void;
  unregisteredDrivers?: UnregisteredDriverSuggestion[];
  registeredDeptMap?: DriverDeptMap;
  onQuickSaveDriver?: (item: QuickSaveDriverInput) => void;
  onQuickSaveAllDrivers?: (items: QuickSaveDriverInput[]) => void;
}

const COLUMNS = [
  { key: 'nrCrt', label: 'nr crt', align: 'center' },
  { key: 'numeSofer', label: 'nume sofer', align: 'left' },
  { key: 'nrCamion', label: 'nr camion', align: 'left' },
  { key: 'scorGeneral', label: 'scor general', align: 'right' },
  { key: 'consumVolvo', label: 'consum Telematică', align: 'right' },
  { key: 'consumGits', label: 'consum Foi Parcurs', align: 'right' },
  { key: 'consumNormat', label: 'consum NORMAT', align: 'right' },
  { key: 'anFabricatie', label: 'an fabricatie', align: 'right' },
  { key: 'km', label: 'km', align: 'right' },
  { key: 'status', label: 'status', align: 'left' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  nrCrt: 54,
  numeSofer: 148,
  nrCamion: 96,
  scorGeneral: 102,
  consumVolvo: 114,
  consumGits: 108,
  consumNormat: 124,
  anFabricatie: 102,
  km: 98,
  status: 140,
};

export const Analiza2RankingsView: React.FC<Analiza2RankingsViewProps> = ({
  pairs,
  departments,
  deptFilter,
  onChangeDeptFilter,
  truckDeptFilter = 'ALL',
  onChangeTruckDeptFilter,
  availableMonths,
  selectedMonths,
  onChangeMonths,
  include2025 = false,
  onToggleInclude2025,
  activeMonthCount = 1,
  minKmAnaliza2,
  autoMinKmAnaliza2,
  isCustomMinKmAnaliza2 = false,
  onChangeMinKmAnaliza2,
  onResetMinKmAnaliza2,
  hideCharts,
  onToggleHideCharts,
  hasVolvoData,
  overLimitThreshold = 1.0,
  onExportExcel,
  onExportPdf,
  onGoToImport,
  unregisteredDrivers = [],
  registeredDeptMap = {},
  onQuickSaveDriver,
  onQuickSaveAllDrivers,
}) => {
  const [search, setSearch] = useState('');
  const [exportingKey, setExportingKey] = useState<'all' | 'best' | 'over' | null>(null);
  const chartsRef = useRef<HTMLDivElement>(null);
  const chartBestRef = useRef<HTMLElement>(null);
  const chartOverRef = useRef<HTMLElement>(null);
  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_analiza2_v3',
    DEFAULT_WIDTHS,
    36
  );

  const allDriverNames = useMemo(() => {
    const set = new Set<string>();
    for (const p of pairs) {
      for (const r of [...p.leftRows, ...p.rightRows]) {
        if (r.numeSofer) set.add(r.numeSofer);
      }
    }
    return Array.from(set).sort();
  }, [pairs]);

  const filteredPairs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pairs;
    const filterList = (list: Analiza2RowItem[]) =>
      list
        .filter(
          (r) =>
            r.numeSofer.toLowerCase().includes(q) ||
            r.nrCamion.toLowerCase().includes(q) ||
            String(r.anFabricatie ?? '').includes(q)
        )
        .map((r, i) => ({ ...r, nrCrt: i + 1 }));

    return pairs.map((p) => ({
      ...p,
      leftRows: filterList(p.leftRows),
      rightRows: filterList(p.rightRows),
    }));
  }, [pairs, search]);

  const topBestTableRows = useMemo(() => {
    return filteredPairs[0]?.leftRows || [];
  }, [filteredPairs]);

  const topOverTableRows = useMemo(() => {
    const p3Right = filteredPairs[2]?.rightRows || [];
    const p1Right = filteredPairs[0]?.rightRows || [];
    const p2Right = filteredPairs[1]?.rightRows || [];
    const seen = new Set<string>();
    const list: Analiza2RowItem[] = [];
    const allCandidates = [...p3Right, ...p1Right, ...p2Right];
    for (const r of allCandidates) {
      const key = `${r.numeSofer}|${r.nrCamion}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(r);
      }
    }
    list.sort((a, b) => {
      const diffA = (a.consumGits ?? 0) - (a.consumNormat ?? 0);
      const diffB = (b.consumGits ?? 0) - (b.consumNormat ?? 0);
      return diffB - diffA;
    });
    return list.map((r, i) => ({ ...r, nrCrt: i + 1 }));
  }, [filteredPairs]);

  const topBestChart = useMemo(() => pairs[0]?.leftRows.slice(0, 8) || [], [pairs]);
  const hasBestVolvo = useMemo(
    () => topBestChart.some((r) => r.consumVolvo != null),
    [topBestChart]
  );
  const maxConsBest = useMemo(
    () =>
      Math.max(
        ...topBestChart.map((r) =>
          Math.max(r.consumGits ?? 0, r.consumVolvo ?? 0, r.consumNormat ?? 0)
        ),
        1
      ),
    [topBestChart]
  );

  const topOverChart = useMemo(() => {
    const p3Right = pairs[2]?.rightRows || [];
    if (p3Right.length > 0) return p3Right.slice(0, 8);
    const p1Right = pairs[0]?.rightRows || [];
    const p2Right = pairs[1]?.rightRows || [];
    const combined = [...p1Right, ...p2Right].sort(
      (a, b) =>
        ((b.consumGits ?? 0) - (b.consumNormat ?? 0)) -
        ((a.consumGits ?? 0) - (a.consumNormat ?? 0))
    );
    return combined.slice(0, 8);
  }, [pairs]);

  const hasOverVolvo = useMemo(
    () => topOverChart.some((r) => r.consumVolvo != null && r.consumNormat != null),
    [topOverChart]
  );
  const maxOverDiff = useMemo(
    () =>
      Math.max(
        ...topOverChart.map((r) =>
          Math.max(
            Math.abs((r.consumGits ?? 0) - (r.consumNormat ?? 0)),
            r.consumVolvo != null && r.consumNormat != null
              ? Math.abs(r.consumVolvo - r.consumNormat)
              : 0
          )
        ),
        1
      ),
    [topOverChart]
  );

  const nrCrtW = getWidth('nrCrt', 36);
  const soferW = getWidth('numeSofer', 114);
  const totalTableWidth = COLUMNS.reduce((sum, col) => sum + getWidth(col.key), 0);

  const renderRankingCard = (
    title: string,
    rows: Analiza2RowItem[],
    variant: 'good' | 'warn'
  ) => (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden flex flex-col">
      <div
        className={`border-b px-4 py-3 flex items-center justify-between gap-2 ${
          variant === 'good'
            ? 'border-emerald-200 bg-emerald-50/70'
            : 'border-red-200 bg-red-50/60'
        }`}
      >
        <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-tight truncate" title={title}>
          {title}
        </h3>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono-num text-xs font-semibold text-slate-600">
            {rows.length} șoferi
          </span>
          <button
            type="button"
            onClick={() => exportAnaliza2SingleTableToPdf(title, rows, variant)}
            disabled={rows.length === 0}
            title={`Exportă tabelul „${title}” ca PDF`}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <FileText className="h-3 w-3 text-red-700" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      <DualScrollContainer className="flex-1" maxHeightClass="max-h-[420px]">
        <table
          style={{
            width: `${totalTableWidth}px`,
            minWidth: `${totalTableWidth}px`,
            maxWidth: `${totalTableWidth}px`,
            tableLayout: 'fixed',
          }}
          className="border-separate border-spacing-0 text-left text-xs"
        >
          <colgroup>
            {COLUMNS.map((col) => {
              const w = getWidth(col.key);
              return (
                <col
                  key={col.key}
                  style={{ width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` }}
                />
              );
            })}
          </colgroup>
          <thead className="sticky top-0 z-30 bg-slate-100 text-slate-800">
            <tr>
              {COLUMNS.map((col, idx) => {
                const w = getWidth(col.key);
                const stickyStyle =
                  idx === 0
                    ? { width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px`, left: '0px' }
                    : idx === 1
                      ? { width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px`, left: `${nrCrtW}px` }
                      : { width: `${w}px`, minWidth: `${w}px`, maxWidth: `${w}px` };

                return (
                  <th
                    key={col.key}
                    style={stickyStyle}
                    className={`relative border-b border-slate-200 bg-slate-100 px-2 py-2 align-middle text-[11px] font-bold whitespace-nowrap ${
                      idx === 0
                        ? 'sticky z-40 text-center border-r border-slate-200'
                        : idx === 1
                          ? 'sticky z-40 border-r border-slate-200'
                          : col.align === 'right'
                            ? 'text-right'
                            : 'text-left'
                    }`}
                  >
                    <span className="block pr-2 truncate" title={col.label}>
                      {col.label}
                    </span>
                    <ColumnResizeHandle
                      onStartResize={(x) => startResize(col.key, x)}
                      onReset={() => resetWidth(col.key)}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-6 text-center text-slate-400">
                  Niciun șofer din departamentul selectat nu îndeplinește criteriile (&ge; {minKmAnaliza2.toLocaleString('ro-RO')} km)
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const actual = r.consumGits ?? r.consumVolvo;
                let rowStatus: RowStatus = 'Fără normă';
                let diff: number | null = null;
                if (actual != null && r.consumNormat != null) {
                  diff = actual - r.consumNormat;
                  if (diff > overLimitThreshold) rowStatus = 'Depășire';
                  else if (diff < -overLimitThreshold) rowStatus = 'Economie';
                  else rowStatus = 'Normal';
                }
                const liters = computeExcessLiters(diff, r.km);
                const camW = getWidth('nrCamion');
                const scorW = getWidth('scorGeneral');
                const cVW = getWidth('consumVolvo');
                const cGW = getWidth('consumGits');
                const cNW = getWidth('consumNormat');
                const anW = getWidth('anFabricatie');
                const kmW = getWidth('km');
                const stW = getWidth('status');
                return (
                  <tr key={`${r.nrCrt}-${r.numeSofer}-${r.nrCamion}`} className="group hover:bg-slate-50">
                    <td
                      style={{ width: `${nrCrtW}px`, minWidth: `${nrCrtW}px`, maxWidth: `${nrCrtW}px`, left: '0px' }}
                      className="sticky z-20 border-b border-r border-slate-200 bg-slate-200 px-1 py-1.5 text-center font-mono-num font-bold text-slate-900 align-top"
                    >
                      {r.nrCrt}
                    </td>
                    <td
                      style={{ width: `${soferW}px`, minWidth: `${soferW}px`, maxWidth: `${soferW}px`, left: `${nrCrtW}px` }}
                      className="sticky z-20 border-b border-r border-slate-200 bg-white group-hover:bg-slate-50 px-1.5 py-1.5 font-medium text-slate-900 whitespace-normal break-words leading-tight align-top"
                    >
                      {r.numeSofer}
                    </td>
                    <td
                      style={{ width: `${camW}px`, minWidth: `${camW}px`, maxWidth: `${camW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 font-mono-num text-slate-700 whitespace-normal break-words leading-tight align-top"
                    >
                      {r.nrCamion}
                    </td>
                    <td
                      style={{ width: `${scorW}px`, minWidth: `${scorW}px`, maxWidth: `${scorW}px` }}
                      className={`border-b border-slate-100 px-1.5 py-1.5 text-right font-mono-num font-semibold whitespace-nowrap align-top ${
                        r.scorGeneral == null
                          ? 'text-slate-400'
                          : r.scorGeneral >= 100
                            ? 'text-emerald-700'
                            : r.scorGeneral < 70
                              ? 'text-red-700'
                              : 'text-slate-700'
                      }`}
                    >
                      {fmtRo(r.scorGeneral, 1)}
                    </td>
                    <td
                      style={{ width: `${cVW}px`, minWidth: `${cVW}px`, maxWidth: `${cVW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 text-right font-mono-num text-slate-700 whitespace-nowrap align-top"
                    >
                      {fmtRo(r.consumVolvo, 1)}
                    </td>
                    <td
                      style={{ width: `${cGW}px`, minWidth: `${cGW}px`, maxWidth: `${cGW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap align-top"
                    >
                      {fmtRo(r.consumGits, 1)}
                    </td>
                    <td
                      style={{ width: `${cNW}px`, minWidth: `${cNW}px`, maxWidth: `${cNW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 text-right font-mono-num text-slate-600 whitespace-nowrap align-top"
                    >
                      {fmtRo(r.consumNormat, 1)}
                    </td>
                    <td
                      style={{ width: `${anW}px`, minWidth: `${anW}px`, maxWidth: `${anW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 text-right font-mono-num text-slate-600 whitespace-nowrap align-top"
                    >
                      {r.anFabricatie ?? '—'}
                    </td>
                    <td
                      style={{ width: `${kmW}px`, minWidth: `${kmW}px`, maxWidth: `${kmW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 text-right font-mono-num text-slate-800 whitespace-nowrap align-top"
                    >
                      {Math.round(r.km).toLocaleString('ro-RO')}
                    </td>
                    <td
                      style={{ width: `${stW}px`, minWidth: `${stW}px`, maxWidth: `${stW}px` }}
                      className="border-b border-slate-100 px-1.5 py-1.5 whitespace-normal break-words leading-tight align-top"
                    >
                      <StatusText
                        status={rowStatus}
                        diffL100={diff}
                        liters={liters}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </DualScrollContainer>
    </section>
  );

  const isAllMonths = selectedMonths.includes('ALL') || selectedMonths.length === 0;
  const monthLabel = isAllMonths
    ? include2025
      ? 'Tot anul (+ 2025)'
      : 'Tot anul (fără 2025)'
    : selectedMonths.length === 1
      ? availableMonths.find((m) => m.key === selectedMonths[0])?.label || selectedMonths[0]
      : `${selectedMonths.length} luni selectate`;

  return (
    <div className="space-y-6">
      {/* Header & Exports */}
      <div className="flex flex-col gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            Analiza 2
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {!isAllMonths ? `${monthLabel} · ` : ''}
            Top buni &amp; top depășiți cu grafice și tabele aferente
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableMonths.length > 0 && (
            <MonthMultiSelect
              availableMonths={availableMonths}
              selectedMonths={selectedMonths}
              onChangeMonths={onChangeMonths}
              include2025={include2025}
              onToggleInclude2025={onToggleInclude2025}
            />
          )}

          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {['ALL', ...departments].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onChangeDeptFilter(d)}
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
            value={minKmAnaliza2}
            autoValue={autoMinKmAnaliza2 ?? activeMonthCount * 10000}
            monthCount={activeMonthCount}
            isCustom={isCustomMinKmAnaliza2}
            onChange={onChangeMinKmAnaliza2}
            onReset={
              onResetMinKmAnaliza2 ??
              (() => onChangeMinKmAnaliza2(autoMinKmAnaliza2 ?? activeMonthCount * 10000))
            }
          />

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Scrie șofer, camion..."
              list="analiza2-driver-suggestions"
              className="w-36 sm:w-48 rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-2.5 text-xs text-slate-900 focus:border-slate-600 focus:outline-none"
            />
            <datalist id="analiza2-driver-suggestions">
              {allDriverNames.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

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
            onClick={onExportExcel}
            disabled={!hasVolvoData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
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
                await onExportPdf(chartsRef.current);
              } finally {
                setExportingKey(null);
              }
            }}
            disabled={!hasVolvoData || exportingKey !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingKey === 'all' ? 'Se generează...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {onQuickSaveDriver && onQuickSaveAllDrivers && unregisteredDrivers.length > 0 && (
        <UnregisteredDriversSuggestionCard
          drivers={unregisteredDrivers}
          departments={departments}
          registeredDeptMap={registeredDeptMap}
          onSaveDriver={onQuickSaveDriver}
          onSaveAllDrivers={onQuickSaveAllDrivers}
          contextLabel="top"
        />
      )}

      {!hasVolvoData ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <p className="text-sm text-slate-600">
            Importă datele Foi Parcurs și Telematică din tabul <span className="font-semibold">⚙ Import</span> pentru a genera graficele și tabelele Top Buni &amp; Top Depășiți.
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
      ) : (
        <>
          {/* Visual Comparison Charts (toggleable via Ascunde graficele) */}
          {!hideCharts && pairs.length > 0 && (
            <div
              ref={chartsRef}
              data-analiza2-charts="true"
              className="grid grid-cols-1 gap-4 xl:grid-cols-2"
            >
              {/* Chart A: Top Buni Punctaj + Consum */}
              <section
                ref={chartBestRef}
                data-pdf-block="true"
                className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
              >
                <div className="border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                      {hasBestVolvo ? 'Top Buni (Foi Parcurs / Telematică / Normat)' : 'Top Buni (Foi Parcurs / Normat)'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {hasBestVolvo
                        ? 'Verde = Gol Foi Parcurs · Portocaliu = Gol Telematică · Gri = Normat'
                        : 'Verde = Gol Foi Parcurs · Gri = Normat'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div data-pdf-hide="true">
                      <ChartMinKmControl
                        value={minKmAnaliza2}
                        autoValue={autoMinKmAnaliza2 ?? activeMonthCount * 10000}
                        monthCount={activeMonthCount}
                        isCustom={isCustomMinKmAnaliza2}
                        onChange={onChangeMinKmAnaliza2}
                        onReset={
                          onResetMinKmAnaliza2 ??
                          (() => onChangeMinKmAnaliza2(autoMinKmAnaliza2 ?? activeMonthCount * 10000))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      data-pdf-hide="true"
                      onClick={async () => {
                        if (!chartBestRef.current || exportingKey) return;
                        setExportingKey('best');
                        try {
                          await exportSingleElementToPdf({
                            element: chartBestRef.current,
                            title: `analiza 2 — Top Buni (${deptFilter})`,
                            filename: `analiza2_Top_Buni_${new Date().toISOString().slice(0, 10)}.pdf`,
                          });
                        } finally {
                          setExportingKey(null);
                        }
                      }}
                      disabled={exportingKey !== null}
                      title="Exportă acest grafic ca PDF"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                    >
                      <FileText className="h-3 w-3 text-red-700" />
                      <span>{exportingKey === 'best' ? '...' : 'PDF'}</span>
                    </button>
                  </div>
                </div>
                <div className="p-3 space-y-2 bg-slate-50/40">
                  {topBestChart.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3 text-center">
                      Niciun șofer în top buni (&ge; {minKmAnaliza2.toLocaleString('ro-RO')} km).
                    </p>
                  ) : (
                    topBestChart.map((r) => (
                      <div
                        key={`best-${r.nrCrt}-${r.numeSofer}-${r.nrCamion}`}
                        className="grid grid-cols-[minmax(108px,1.05fr)_minmax(0,1fr)_auto] items-center gap-2.5 text-xs"
                      >
                        <div className="truncate font-medium text-slate-800">
                          {r.numeSofer}{' '}
                          <span className="font-mono-num text-slate-400">({r.anFabricatie})</span>
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="h-2 w-full rounded-xs bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600"
                              style={{
                                width: `${Math.min(
                                   100,
                                   ((r.consumGits ?? 0) / maxConsBest) * 100
                                 )}%`,
                              }}
                            />
                          </div>
                          {r.consumVolvo != null && (
                            <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-orange-500"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    (r.consumVolvo / maxConsBest) * 100
                                  )}%`,
                                }}
                              />
                            </div>
                          )}
                          <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-slate-500"
                              style={{
                                width: `${Math.min(
                                  100,
                                  ((r.consumNormat ?? 0) / maxConsBest) * 100
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                        <div className="text-right font-mono-num tabular-nums whitespace-nowrap text-[11px] text-slate-700 shrink-0">
                          <span className="text-slate-400">FP </span>
                          <span className="font-semibold text-emerald-700">
                            {fmtRo(r.consumGits, 1)}
                          </span>
                          {r.consumVolvo != null && (
                            <>
                              {' / '}
                              <span className="text-orange-500">T </span>
                              <span className="font-semibold text-orange-600">
                                {fmtRo(r.consumVolvo, 1)}
                              </span>
                            </>
                          )}
                          {' · N '}
                          {fmtRo(r.consumNormat, 1)} ·{' '}
                          <span className="text-slate-800 font-semibold">
                            {fmtRo(r.scorGeneral, 0)}p
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Chart B: Top Depășiri consum gol Foi Parcurs vs Telematică vs Normat */}
              <section
                ref={chartOverRef}
                data-pdf-block="true"
                className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
              >
                <div className="border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
                      {hasOverVolvo ? 'Top Depășiri (Foi Parcurs / Telematică)' : 'Top Depășiri vs. Normat'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {hasOverVolvo
                        ? 'Diferență vs. Normat: Roșu/Chihlimbar = Foi Parcurs · Portocaliu/Turcoaz = Telematică (L/100)'
                        : 'Diferență Gol Foi Parcurs − Normat (L/100 și litri)'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div data-pdf-hide="true">
                      <ChartMinKmControl
                        value={minKmAnaliza2}
                        autoValue={autoMinKmAnaliza2 ?? activeMonthCount * 10000}
                        monthCount={activeMonthCount}
                        isCustom={isCustomMinKmAnaliza2}
                        onChange={onChangeMinKmAnaliza2}
                        onReset={
                          onResetMinKmAnaliza2 ??
                          (() => onChangeMinKmAnaliza2(autoMinKmAnaliza2 ?? activeMonthCount * 10000))
                        }
                      />
                    </div>
                    <button
                      type="button"
                      data-pdf-hide="true"
                      onClick={async () => {
                        if (!chartOverRef.current || exportingKey) return;
                        setExportingKey('over');
                        try {
                          await exportSingleElementToPdf({
                            element: chartOverRef.current,
                            title: `analiza 2 — Top Depasiri vs Normat (${deptFilter})`,
                            filename: `analiza2_Top_Depasiri_${new Date().toISOString().slice(0, 10)}.pdf`,
                          });
                        } finally {
                          setExportingKey(null);
                        }
                      }}
                      disabled={exportingKey !== null}
                      title="Exportă acest grafic ca PDF"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                    >
                      <FileText className="h-3 w-3 text-red-700" />
                      <span>{exportingKey === 'over' ? '...' : 'PDF'}</span>
                    </button>
                  </div>
                </div>
                <div className="p-3 space-y-2 bg-slate-50/40">
                  {topOverChart.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3 text-center">
                      Nicio depășire detectată (&ge; {minKmAnaliza2.toLocaleString('ro-RO')} km).
                    </p>
                  ) : (
                    topOverChart.map((r) => {
                      const diff = (r.consumGits ?? 0) - (r.consumNormat ?? 0);
                      const liters = computeExcessLiters(diff, r.km);
                      const pct = Math.min(100, Math.max(4, (Math.abs(diff) / maxOverDiff) * 100));
                      const volvoDiff =
                        r.consumVolvo != null && r.consumNormat != null
                          ? r.consumVolvo - r.consumNormat
                          : null;
                      const volvoPct =
                        volvoDiff != null
                          ? Math.min(100, Math.max(4, (Math.abs(volvoDiff) / maxOverDiff) * 100))
                          : 0;
                      return (
                        <div
                          key={`over-${r.nrCrt}-${r.numeSofer}-${r.nrCamion}`}
                          className="grid grid-cols-[minmax(108px,1.05fr)_minmax(0,1fr)_auto] items-center gap-2.5 text-xs"
                        >
                          <div className="truncate font-medium text-slate-800">
                            {r.numeSofer}{' '}
                            <span className="font-mono-num text-slate-400">({r.nrCamion})</span>
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="h-2 w-full rounded-xs bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full ${diff >= 2 ? 'bg-red-600' : 'bg-amber-500'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            {volvoDiff != null && (
                              <div className="h-1.5 w-full rounded-xs bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full ${
                                    volvoDiff <= 0
                                      ? 'bg-teal-500'
                                      : volvoDiff >= 2
                                        ? 'bg-orange-600'
                                        : 'bg-orange-400'
                                  }`}
                                  style={{ width: `${volvoPct}%` }}
                                />
                              </div>
                            )}
                          </div>
                          <div className="text-right font-mono-num tabular-nums leading-tight whitespace-nowrap shrink-0">
                            <div
                              className={`text-[11px] font-semibold ${
                                diff >= 2 ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              FP {diff > 0 ? `+${fmtRo(diff, 2)}` : fmtRo(diff, 2)} L/100
                              {liters != null ? ` (+${Math.round(liters).toLocaleString('ro-RO')} L)` : ''}
                            </div>
                            {volvoDiff != null && (
                              <div
                                className={`text-[10px] font-semibold ${
                                  volvoDiff <= 0 ? 'text-teal-700' : 'text-orange-600'
                                }`}
                              >
                                T {volvoDiff > 0 ? `+${fmtRo(volvoDiff, 2)}` : fmtRo(volvoDiff, 2)} L/100
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>
          )}

          {/* Tabelele aferente: Top Buni & Top Depășiți */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {renderRankingCard(
              'Top Buni — Punctaj și Consum',
              topBestTableRows,
              'good'
            )}
            {renderRankingCard(
              'Top Depășiți — Depășire vs. Normat',
              topOverTableRows,
              'warn'
            )}
          </div>
        </>
      )}
    </div>
  );
};

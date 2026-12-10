import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CloudDownload,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FleetTruckMap,
  FleetTruckMeta,
  GitsRecord,
  NormRulesConfig,
  PendingImportState,
  VolvoRawRow,
} from '../types/fleet';
import {
  colLetter,
  DEFAULT_DEPARTMENTS,
  EXCLUSION_DEPARTMENT,
  getNormRuleDeptLabel,
  getNormRuleKey,
  getTruckState,
  isAutoExclusionDept,
  isDeptIncludedInCharts,
  NORM_RULE_DEPTS,
  normalizeDeptName,
  parseNum,
  plate,
} from '../utils/fleetEngine';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { exportCamioaneToExcel, exportCamioaneToPdf } from '../utils/exporters';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { PendingImportCard } from './PendingImportCard';

type SheetTargetKey = 'gits' | 'volvo' | 'camioane' | 'soferi';

interface CamioaneViewProps {
  fleet: FleetTruckMap;
  volvo: VolvoRawRow[];
  gits: GitsRecord[];
  statusMessage: string;
  departments: string[];
  onAddDepartment: (name: string) => void;
  onDeleteDepartment: (name: string) => void;
  normRules: NormRulesConfig;
  onUpdateNormRules: (next: NormRulesConfig) => void;
  onSaveNormRules?: () => void;
  onSyncNormRulesFromFleet?: (mode: 'missing_only' | 'overwrite_from_fleet') => void;
  onApplyNormRules: (mode: 'missing_only' | 'overwrite_matching') => void;
  onGoToImport: () => void;
  onImportCamioaneFile?: (file: File) => void;
  onPullCamioaneGoogleSheet?: () => Promise<void> | void;
  syncingGoogleSheet?: boolean;
  pendingImport?: PendingImportState | null;
  pendingCounts?: Record<SheetTargetKey, number>;
  onTogglePendingTarget?: (target: SheetTargetKey) => void;
  onToggleTruckDiff?: (plateKey: string) => void;
  onToggleDriverDiff?: (driverKey: string) => void;
  onToggleDriverDiffLiquidate?: (driverKey: string) => void;
  onToggleDriverDiffExclude?: (driverKey: string) => void;
  onToggleAbsentTruck?: (plateKey: string) => void;
  onToggleAbsentDriver?: (driverKey: string) => void;
  onToggleAbsentDriverExclude?: (driverKey: string) => void;
  onBatchDiffSelect?: (kind: 'camioane' | 'soferi', action: 'all' | 'none' | 'new_only') => void;
  onConfirmImport?: (mode: 'add' | 'rep') => void;
  onCancelImport?: () => void;
  onUpdateTruck: (plateKey: string, field: keyof FleetTruckMeta, value: string) => void;
  onToggleTruckAltConsum: (plateKey: string, altConsum: boolean) => void;
  onToggleTruckSold: (plateKey: string, sold: boolean) => void;
  onToggleTruckExcluded: (plateKey: string, excluded: boolean) => void;
  onBatchExcludeSold: (excluded: boolean) => void;
  onRenameTruck: (oldPlate: string, newPlate: string) => void;
  onDeleteTruck: (plateKey: string) => void;
  chartDepts?: Record<string, boolean>;
  onToggleDeptInCharts?: (dept: string, included: boolean) => void;
}

type TruckFilter = string;

const COLS = [
  { key: 'nr', label: 'NR. INMATRICULARE' },
  { key: 'an', label: 'AN FABRICATIE' },
  { key: 'normat', label: 'CONSUM NORMAT' },
  { key: 'dept', label: 'DEPARTAMENT' },
  { key: 'altConsum', label: 'ALT CONSUM' },
  { key: 'vanduta', label: 'VÂNDUTĂ' },
  { key: 'exclus', label: 'EXCLUS DIN CALCUL' },
  { key: 'act', label: '' },
] as const;

const DEFAULT_WIDTHS: Record<string, number> = {
  nr: 150,
  an: 112,
  normat: 124,
  dept: 118,
  altConsum: 102,
  vanduta: 86,
  exclus: 142,
  act: 40,
};

const PAGE_SIZE = 100;

interface EditableCellInputProps {
  value: string;
  placeholder?: string;
  inputMode?: 'text' | 'numeric' | 'decimal';
  className?: string;
  onCommit: (nextVal: string) => void;
}

const EditableCellInput: React.FC<EditableCellInputProps> = ({
  value,
  placeholder,
  inputMode = 'text',
  className = '',
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const lastCommittedRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    setDraft(value);
    draftRef.current = value;
    lastCommittedRef.current = value;
  }, [value]);

  const flushCommit = () => {
    if (draftRef.current !== lastCommittedRef.current) {
      const next = draftRef.current;
      lastCommittedRef.current = next;
      onCommitRef.current(next);
    }
  };

  useEffect(() => {
    return () => {
      flushCommit();
    };
  }, []);

  return (
    <input
      type="text"
      inputMode={inputMode}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => {
        const next = e.target.value;
        draftRef.current = next;
        setDraft(next);
      }}
      onBlur={flushCommit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};

export const CamioaneView: React.FC<CamioaneViewProps> = ({
  fleet,
  volvo,
  gits,
  statusMessage,
  departments,
  onAddDepartment,
  onDeleteDepartment,
  normRules,
  onUpdateNormRules,
  onSaveNormRules,
  onSyncNormRulesFromFleet,
  onApplyNormRules,
  onGoToImport,
  onImportCamioaneFile,
  onPullCamioaneGoogleSheet,
  syncingGoogleSheet = false,
  pendingImport = null,
  pendingCounts,
  onTogglePendingTarget,
  onToggleTruckDiff,
  onToggleDriverDiff,
  onToggleDriverDiffLiquidate,
  onToggleDriverDiffExclude,
  onToggleAbsentTruck,
  onToggleAbsentDriver,
  onToggleAbsentDriverExclude,
  onBatchDiffSelect,
  onConfirmImport,
  onCancelImport,
  onUpdateTruck,
  onToggleTruckAltConsum,
  onToggleTruckSold,
  onToggleTruckExcluded,
  onBatchExcludeSold,
  onRenameTruck,
  onDeleteTruck,
  chartDepts,
  onToggleDeptInCharts,
}) => {
  const [newPlate, setNewPlate] = useState('');
  const [newDeptName, setNewDeptName] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<TruckFilter>('EXTERN');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [newYearInput, setNewYearInput] = useState('2027');
  const [page, setPage] = useState(1);
  const [showAllRows, setShowAllRows] = useState(false);
  const [exportingRulesPdf, setExportingRulesPdf] = useState(false);
  const rulesMatrixRef = useRef<HTMLElement>(null);

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_camioane_v3',
    { _rowNum: 36, ...DEFAULT_WIDTHS },
    36
  );
  const rowNumW = getWidth('_rowNum', 36);
  const totalTrucksTableWidth =
    rowNumW + COLS.reduce((sum, c) => sum + getWidth(c.key), 0);

  const {
    getWidth: getRuleW,
    startResize: startRuleResize,
    resetWidth: resetRuleWidth,
  } = useResizableColumns(
    'cf_cols_norm_rules_v2',
    {
      year: 76,
      activeCount: 80,
      act: 40,
    },
    38
  );

  const allPlates = useMemo(() => {
    const set = new Set<string>(Object.keys(fleet));
    for (const r of volvo) {
      const p = plate(r.c);
      if (p) set.add(p);
    }
    for (const g of gits) {
      const p = plate(g.a);
      if (p) set.add(p);
    }
    const list = Array.from(set).filter(Boolean);
    const rankMap = new Map<string, number>();
    for (const p of list) {
      const isMis = getTruckState(p, fleet) === 'mis' ? 0 : 1;
      const isSold = fleet[p]?.vanduta ? 1 : 0;
      rankMap.set(p, isMis * 2 + isSold);
    }
    return list.sort(
      (a, b) => (rankMap.get(a) ?? 0) - (rankMap.get(b) ?? 0) || a.localeCompare(b)
    );
  }, [fleet, volvo, gits]);

  const stats = useMemo(() => {
    let complete = 0;
    let incomplete = 0;
    let sold = 0;
    let excludedCount = 0;
    let altConsumCount = 0;
    let active = 0;
    for (const p of allPlates) {
      const meta = fleet[p];
      const isExcl = Boolean(meta?.exclusDinCalcul) || isAutoExclusionDept(meta?.d);
      if (isExcl) excludedCount++;
      if (meta?.altConsum) altConsumCount++;
      if (!meta?.vanduta && !isExcl) active++;
      if (meta?.vanduta) {
        sold++;
      } else if (getTruckState(p, fleet) === '') {
        complete++;
      } else {
        incomplete++;
      }
    }
    return {
      total: allPlates.length,
      active,
      complete,
      incomplete,
      sold,
      excludedCount,
      altConsumCount,
    };
  }, [allPlates, fleet]);

  const filteredPlates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPlates.filter((p) => {
      const meta = fleet[p] || {};
      const isSold = Boolean(meta.vanduta);
      const isExcl = Boolean(meta.exclusDinCalcul) || isAutoExclusionDept(meta.d);
      const ts = getTruckState(p, fleet);

      if (filter === 'INCOMPLETE' && (isSold || isExcl || ts === '')) return false;
      if (filter === 'SOLD' && !isSold) return false;
      if (filter === 'EXCLUS' && !isExcl) return false;
      if (filter === 'ALT_CONSUM' && !meta.altConsum) return false;
      if (
        filter !== 'ALL' &&
        filter !== 'INCOMPLETE' &&
        filter !== 'SOLD' &&
        filter !== 'EXCLUS' &&
        filter !== 'ALT_CONSUM' &&
        (isSold || normalizeDeptName(meta.d) !== filter)
      ) {
        return false;
      }

      if (q) {
        const yearStr = meta.y != null ? String(meta.y) : '';
        const deptStr = (meta.d || '').toLowerCase();
        if (
          !p.toLowerCase().includes(q) &&
          !yearStr.includes(q) &&
          !deptStr.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [allPlates, fleet, filter, search]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredPlates.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visiblePlates = useMemo(() => {
    if (showAllRows || filteredPlates.length <= PAGE_SIZE) return filteredPlates;
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredPlates.slice(start, start + PAGE_SIZE);
  }, [filteredPlates, showAllRows, safePage]);

  // All years displayed in the Norm Rules matrix (configured years + any years on existing trucks)
  const matrixYears = useMemo(() => {
    const s = new Set<number>(normRules.years || []);
    for (const meta of Object.values(fleet)) {
      if (meta?.y != null && Number.isFinite(meta.y)) {
        s.add(Math.round(meta.y));
      }
    }
    return Array.from(s).sort((a, b) => b - a);
  }, [normRules.years, fleet]);

  // Count active (non-sold) trucks matching each (year, dept) pair
  const matchCountByYearDept = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of allPlates) {
      const meta = fleet[p];
      if (!meta || meta.vanduta) continue;
      const key = getNormRuleKey(meta.y, meta.d, meta.altConsum);
      if (key) {
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return counts;
  }, [allPlates, fleet]);

  const totalAffectedByRules = useMemo(() => {
    let missingCount = 0;
    let totalMatching = 0;
    for (const p of allPlates) {
      const meta = fleet[p];
      if (!meta || meta.vanduta) continue;
      const key = getNormRuleKey(meta.y, meta.d, meta.altConsum);
      if (!key) continue;
      let val = normRules.rules[key];
      if ((val == null || val <= 0) && key.endsWith('|ALT_CONSUM')) {
        val = normRules.rules[`${Math.round(meta.y!)}|COMUNITATE`];
      }
      if (typeof val === 'number' && val > 0) {
        totalMatching++;
        if (meta.n == null || meta.n <= 0) missingCount++;
      }
    }
    return { missingCount, totalMatching };
  }, [allPlates, fleet, normRules.rules]);

  const normRuleDepts = useMemo(() => {
    const base: string[] = [...NORM_RULE_DEPTS];
    const seen = new Set<string>(base);
    for (const d of departments) {
      if (d === 'COMUNITATE' || isAutoExclusionDept(d) || seen.has(d)) continue;
      seen.add(d);
      base.push(d);
    }
    return base;
  }, [departments]);

  const defaultDeptSet = useMemo(() => new Set<string>(DEFAULT_DEPARTMENTS), []);
  const customDepartments = useMemo(
    () => departments.filter((d) => !defaultDeptSet.has(d)),
    [departments, defaultDeptSet]
  );

  const handleAddYear = () => {
    const y = Math.round(Number(newYearInput));
    if (!Number.isFinite(y) || y < 1990 || y > 2100) return;
    if (!normRules.years.includes(y)) {
      onUpdateNormRules({
        ...normRules,
        years: [y, ...normRules.years].sort((a, b) => b - a),
      });
    }
    setNewYearInput(String(y + 1));
  };

  const handleRemoveYear = (year: number) => {
    const nextRules = { ...normRules.rules };
    for (const d of normRuleDepts) {
      delete nextRules[`${year}|${d}`];
    }
    delete nextRules[`${year}|COMUNITATE`];
    onUpdateNormRules({
      ...normRules,
      years: normRules.years.filter((y) => y !== year),
      rules: nextRules,
    });
  };

  const handleUpdateRuleCell = (year: number, dept: string, rawVal: string) => {
    const key = `${year}|${dept}`;
    const parsed = parseNum(rawVal);
    const nextRules = { ...normRules.rules };
    if (parsed == null || parsed <= 0) {
      delete nextRules[key];
    } else {
      nextRules[key] = parsed;
    }
    onUpdateNormRules({
      ...normRules,
      years: normRules.years.includes(year)
        ? normRules.years
        : [year, ...normRules.years].sort((a, b) => b - a),
      rules: nextRules,
    });
  };

  const handleAddNew = () => {
    const np = plate(newPlate);
    if (!np) return;
    onRenameTruck('', np);
    setNewPlate('');
  };

  const handleCreateDepartment = () => {
    const clean = normalizeDeptName(newDeptName);
    if (!clean) return;
    onAddDepartment(clean);
    setNewDeptName('');
  };

  return (
    <div className="space-y-4">

      {/* Header */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
              CAMIOANE — Date Tehnice &amp; Norme Automate
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Configurează consumul normat automat pe an fabricație și departament (EXTERN, INTERN, ALT CONSUM) sau editează individual.
            </p>
          </div>
          {statusMessage && (
            <span className="text-xs font-medium text-emerald-700 shrink-0">{statusMessage}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRulesOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600" />
            <span>Norme automate (An / Dept.)</span>
            {rulesOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => exportCamioaneToPdf(fleet, filteredPlates, filter)}
            disabled={filteredPlates.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={() => exportCamioaneToExcel(fleet, filteredPlates, normRules)}
            disabled={filteredPlates.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-emerald-700" />
            <span>Export Excel</span>
          </button>
          {onImportCamioaneFile && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-700 bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors whitespace-nowrap">
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-100" />
              <span>Importă Sheet CAMIOANE</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportCamioaneFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
          {onPullCamioaneGoogleSheet && (
            <button
              type="button"
              disabled={syncingGoogleSheet}
              onClick={() => void onPullCamioaneGoogleSheet()}
              title="Descarcă direct foaia CAMIOANE din Google Sheet (cu norme și departamente)"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <CloudDownload className={`h-3.5 w-3.5 text-emerald-700 ${syncingGoogleSheet ? 'animate-pulse' : ''}`} />
              <span>{syncingGoogleSheet ? 'Se descarcă...' : 'Din Google Sheet'}</span>
            </button>
          )}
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

      {pendingImport && pendingCounts && onTogglePendingTarget && onConfirmImport && onCancelImport && (
        <PendingImportCard
          pending={pendingImport}
          counts={pendingCounts}
          onToggleTarget={onTogglePendingTarget}
          onToggleTruckDiff={onToggleTruckDiff}
          onToggleDriverDiff={onToggleDriverDiff}
          onToggleDriverDiffLiquidate={onToggleDriverDiffLiquidate}
          onToggleDriverDiffExclude={onToggleDriverDiffExclude}
          onToggleAbsentTruck={onToggleAbsentTruck}
          onToggleAbsentDriver={onToggleAbsentDriver}
          onToggleAbsentDriverExclude={onToggleAbsentDriverExclude}
          onBatchDiffSelect={onBatchDiffSelect}
          onConfirm={onConfirmImport}
          onCancel={onCancelImport}
        />
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] lg:grid-cols-4">
        <div className="min-w-0 px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500 whitespace-nowrap truncate">Total Flotă (Total / Activi)</div>
          <div className="mt-0.5 font-mono-num text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
            {stats.total}
            <span className="text-slate-300 font-semibold">/</span>
            <span className="text-emerald-700">{stats.active}</span>{' '}
            <span className="text-xs font-normal text-slate-500">camioane</span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Date Complete</div>
          <div className="mt-0.5 font-mono-num text-lg font-bold text-emerald-700">
            {stats.complete}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Necesită Completare</div>
          <div
            className={`mt-0.5 font-mono-num text-lg font-bold ${
              stats.incomplete > 0 ? 'text-amber-700' : 'text-slate-700'
            }`}
          >
            {stats.incomplete}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">Mașini Vândute / Excluse</div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono-num">
            <span className="text-lg font-bold text-slate-600">{stats.sold}</span>
            {stats.excludedCount > 0 && (
              <span className="text-[11px] font-medium text-red-700">
                ({stats.excludedCount} excluse din calcul)
              </span>
            )}
          </div>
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
            title="Orice mașină sau șofer trecut pe EXCLUS este exclus automat din calcule"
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
                  onClick={() => {
                    if (filter === d) setFilter('ALL');
                    onDeleteDepartment(d);
                  }}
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

      {/* Automatic Normed Consumption Rules by Year & Department */}
      {rulesOpen && (
        <section
          ref={rulesMatrixRef}
          className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
        >
          <div className="border-b border-slate-200 px-4 py-3 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-slate-600 shrink-0" />
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Consum Normat Automat în funcție de An Fabricație &amp; Departament
                </h3>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Exemplu: An <span className="font-mono-num font-semibold text-slate-700">2026</span> +{' '}
                <span className="font-semibold text-slate-700">EXTERN</span> ={' '}
                <span className="font-mono-num font-semibold text-slate-700">17,5</span> L/100 · poți seta valori diferite pentru{' '}
                <span className="font-semibold text-slate-700">INTERN</span>,{' '}
                <span className="font-semibold text-slate-700">ALT CONSUM</span> și adăuga ani noi (ex. 2027)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={normRules.autoApply}
                  onChange={(e) =>
                    onUpdateNormRules({ ...normRules, autoApply: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
                />
                <span>Aplică automat la editare / import</span>
              </label>

              <div className="inline-flex items-center gap-1">
                <input
                  type="number"
                  min="1990"
                  max="2100"
                  value={newYearInput}
                  onChange={(e) => setNewYearInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddYear();
                    }
                  }}
                  aria-label="An nou pentru norme"
                  placeholder="ex. 2027"
                  className="w-20 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono-num font-semibold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddYear}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Adaugă an</span>
                </button>
              </div>

              <button
                type="button"
                data-pdf-hide="true"
                onClick={async () => {
                  if (!rulesMatrixRef.current || exportingRulesPdf) return;
                  setExportingRulesPdf(true);
                  try {
                    await exportSingleElementToPdf({
                      element: rulesMatrixRef.current,
                      title: 'Matrice Norme Automate — Consum Normat pe An & Departament',
                      filename: `Norme_Automate_Camioane_${new Date().toISOString().slice(0, 10)}.pdf`,
                    });
                  } finally {
                    setExportingRulesPdf(false);
                  }
                }}
                disabled={exportingRulesPdf}
                title="Exportă matricea normelor automate ca PDF"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5 text-red-700" />
                <span>{exportingRulesPdf ? '...' : 'PDF'}</span>
              </button>
            </div>
          </div>

          {(() => {
            const rYearW = getRuleW('year', 76);
            const rDeptWidths = normRuleDepts.map((d) => getRuleW(`d_${d}`, 112));
            const rActiveW = getRuleW('activeCount', 80);
            const rActW = getRuleW('act', 40);
            const totalRulesW =
              rYearW + rDeptWidths.reduce((s, v) => s + v, 0) + rActiveW + rActW;
            return (
          <div className="overflow-x-auto">
            <table
              style={{
                width: `${totalRulesW}px`,
                minWidth: `${totalRulesW}px`,
                maxWidth: `${totalRulesW}px`,
                tableLayout: 'fixed',
              }}
              className="border-collapse text-left text-xs"
            >
              <colgroup>
                <col style={{ width: `${rYearW}px`, minWidth: `${rYearW}px`, maxWidth: `${rYearW}px` }} />
                {normRuleDepts.map((dept, i) => (
                  <col
                    key={dept}
                    style={{ width: `${rDeptWidths[i]}px`, minWidth: `${rDeptWidths[i]}px`, maxWidth: `${rDeptWidths[i]}px` }}
                  />
                ))}
                <col style={{ width: `${rActiveW}px`, minWidth: `${rActiveW}px`, maxWidth: `${rActiveW}px` }} />
                <col style={{ width: `${rActW}px`, minWidth: `${rActW}px`, maxWidth: `${rActW}px` }} />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-700">
                  <th
                    style={{ width: `${rYearW}px`, minWidth: `${rYearW}px`, maxWidth: `${rYearW}px` }}
                    className="relative px-2.5 py-2 font-semibold align-top text-[11px] whitespace-normal break-words leading-tight"
                  >
                    <span className="block pr-2">An Fabricație</span>
                    <ColumnResizeHandle
                      onStartResize={(x) => startRuleResize('year', x, 76)}
                      onReset={() => resetRuleWidth('year')}
                    />
                  </th>
                  {normRuleDepts.map((dept, i) => {
                    const dk = `d_${dept}`;
                    const dw = rDeptWidths[i];
                    return (
                      <th
                        key={dept}
                        style={{ width: `${dw}px`, minWidth: `${dw}px`, maxWidth: `${dw}px` }}
                        className="relative px-2 py-2 font-semibold align-top text-[11px] whitespace-normal break-words leading-tight"
                      >
                        <span className="block pr-2">{getNormRuleDeptLabel(dept)} (L/100)</span>
                        <ColumnResizeHandle
                          onStartResize={(x) => startRuleResize(dk, x, 112)}
                          onReset={() => resetRuleWidth(dk)}
                        />
                      </th>
                    );
                  })}
                  <th
                    style={{ width: `${rActiveW}px`, minWidth: `${rActiveW}px`, maxWidth: `${rActiveW}px` }}
                    className="relative px-2 py-2 font-semibold text-right align-top text-[11px] whitespace-normal break-words leading-tight"
                  >
                    <span className="block pr-2">Camioane active</span>
                    <ColumnResizeHandle
                      onStartResize={(x) => startRuleResize('activeCount', x, 80)}
                      onReset={() => resetRuleWidth('activeCount')}
                    />
                  </th>
                  <th
                    style={{ width: `${rActW}px`, minWidth: `${rActW}px`, maxWidth: `${rActW}px` }}
                    className="relative px-2 py-2"
                  >
                    <ColumnResizeHandle
                      onStartResize={(x) => startRuleResize('act', x, 40)}
                      onReset={() => resetRuleWidth('act')}
                    />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {matrixYears.map((year) => {
                  const rowMatchTotal = normRuleDepts.reduce(
                    (acc, d) => acc + (matchCountByYearDept[`${year}|${d}`] || 0),
                    0
                  );
                  return (
                    <tr key={year} className="hover:bg-slate-50/70">
                      <td className="px-2.5 py-2 font-mono-num font-bold text-slate-900">
                        {year}
                      </td>
                      {normRuleDepts.map((dept) => {
                        const key = `${year}|${dept}`;
                        const val =
                          normRules.rules[key] ??
                          (dept === 'ALT_CONSUM' ? normRules.rules[`${year}|COMUNITATE`] : undefined);
                        const count = matchCountByYearDept[key] || 0;
                        return (
                          <td key={dept} className="px-2 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <EditableCellInput
                                value={val != null && val > 0 ? String(val) : ''}
                                inputMode="decimal"
                                placeholder="17.5"
                                onCommit={(next) => handleUpdateRuleCell(year, dept, next)}
                                className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono-num font-semibold text-slate-900 placeholder:text-slate-300 focus:border-slate-600 focus:outline-none"
                              />
                              {count > 0 && (
                                <span className="font-mono-num text-[10px] text-slate-400 whitespace-nowrap">
                                  {count}
                                </span>
                              )}
                            </div>
                          </td>
                        );
                      })}
                      <td className="px-2 py-2 text-right font-mono-num text-slate-500">
                        {rowMatchTotal} cam.
                      </td>
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleRemoveYear(year)}
                          title={`Elimină anul ${year} din reguli`}
                          aria-label={`Elimină anul ${year}`}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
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
            );
          })()}

          <div className="border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-[11px] text-slate-600 font-mono-num">
              <span className="font-semibold text-slate-900">{totalAffectedByRules.totalMatching}</span>{' '}
              camioane se potrivesc regulilor configurate ({totalAffectedByRules.missingCount} fără normat completat)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onSyncNormRulesFromFleet && (
                <button
                  type="button"
                  onClick={() => onSyncNormRulesFromFleet('overwrite_from_fleet')}
                  title="Preia automat normele (An × Departament) din camioanele importate în sheet-ul CAMIOANE"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-sky-700" />
                  <span>Preia norme din CAMIOANE</span>
                </button>
              )}
              {onSaveNormRules && (
                <button
                  type="button"
                  onClick={() => {
                    if (document.activeElement instanceof HTMLElement) {
                      document.activeElement.blur();
                    }
                    setTimeout(() => onSaveNormRules(), 20);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Salvează normele</span>
                </button>
              )}
              <button
                type="button"
                disabled={totalAffectedByRules.missingCount === 0}
                onClick={() => onApplyNormRules('missing_only')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                <span>Completează doar unde lipsește</span>
              </button>
              <button
                type="button"
                disabled={totalAffectedByRules.totalMatching === 0}
                onClick={() => onApplyNormRules('overwrite_matching')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Aplică la toate camioanele potrivite</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {[
              { key: 'ALL', label: `Toate (${allPlates.length})` },
              { key: 'INCOMPLETE', label: `Incomplete (${stats.incomplete})` },
              ...departments
                .filter((d) => !isAutoExclusionDept(d))
                .map((d) => ({ key: d, label: d })),
              { key: 'ALT_CONSUM', label: `Alt consum (${stats.altConsumCount})` },
              { key: 'EXCLUS', label: `Excluse (${stats.excludedCount})` },
              { key: 'SOLD', label: `Vândute (${stats.sold})` },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setFilter(item.key)}
                className={`rounded-md px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                  filter === item.key
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {filter === 'SOLD' && stats.sold > 0 && (
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => onBatchExcludeSold(true)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                Exclude toate din calcul
              </button>
              {stats.excludedCount > 0 && (
                <button
                  type="button"
                  onClick={() => onBatchExcludeSold(false)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-medium text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                >
                  Include toate
                </button>
              )}
            </div>
          )}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Caută nr. camion, an, dept..."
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

      {/* Main Truck Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <DualScrollContainer maxHeightClass="max-h-[68vh]">
          <table
            style={{
              width: `${totalTrucksTableWidth}px`,
              minWidth: `${totalTrucksTableWidth}px`,
              maxWidth: `${totalTrucksTableWidth}px`,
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
                  className="sticky z-40 border-r border-b border-slate-200 bg-slate-100 px-1 py-1 text-center font-normal text-slate-400 relative"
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
                      className={`relative border-r border-b border-slate-200 bg-slate-100 px-1.5 py-1 text-center font-normal text-slate-400 ${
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
                      className={`relative border-r border-b border-slate-600 bg-slate-700 px-2 py-2 align-middle text-left text-[11px] font-bold text-slate-100 whitespace-nowrap ${
                        i === 0 ? 'sticky z-40' : ''
                      } ${c.key === 'altConsum' || c.key === 'vanduta' || c.key === 'exclus' ? 'text-center' : ''}`}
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
              {visiblePlates.map((p, idx) => {
                const meta = fleet[p] || {};
                const isSold = Boolean(meta.vanduta);
                const isAltConsum = Boolean(meta.altConsum);
                const isAutoExclDept = isAutoExclusionDept(meta.d);
                const isExcluded = Boolean(meta.exclusDinCalcul) || isAutoExclDept;
                const ts = getTruckState(p, fleet);
                const incField = (val: unknown) => {
                  if (isSold || isAutoExclDept) return 'bg-slate-50 text-slate-400';
                  return val == null || val === ''
                    ? 'bg-amber-50/90 text-amber-950'
                    : 'bg-white text-slate-900';
                };
                const rowNum = (showAllRows ? 0 : (safePage - 1) * PAGE_SIZE) + idx + 2;
                const nrW = getWidth('nr');
                const anW = getWidth('an');
                const normatW = getWidth('normat');
                const deptW = getWidth('dept');
                const altW = getWidth('altConsum');
                const vandW = getWidth('vanduta');
                const exclW = getWidth('exclus');
                const actW = getWidth('act');
                return (
                  <tr key={p} className="group hover:bg-slate-50/80">
                    <th
                      style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                      className="sticky z-20 border-r border-b border-slate-200 bg-slate-100 px-1 py-1.5 text-center font-normal text-slate-500 font-mono-num"
                    >
                      {rowNum}
                    </th>
                    <td
                      style={{ width: `${nrW}px`, minWidth: `${nrW}px`, maxWidth: `${nrW}px`, left: `${rowNumW}px` }}
                      className={`sticky z-20 border-r border-b border-slate-200 p-0 ${
                        isSold
                          ? 'bg-slate-100 text-slate-500 line-through'
                          : ts === 'mis'
                            ? 'bg-red-50 text-red-900 font-bold'
                            : 'bg-white group-hover:bg-slate-50 text-slate-900 font-semibold'
                      }`}
                    >
                      <EditableCellInput
                        value={p}
                        onCommit={(val) => {
                          const np = plate(val);
                          if (np && np !== p) onRenameTruck(p, np);
                        }}
                        className="w-full bg-transparent px-2 py-2 font-mono-num focus:outline-2 focus:outline-slate-600"
                      />
                    </td>
                    <td
                      style={{ width: `${anW}px`, minWidth: `${anW}px`, maxWidth: `${anW}px` }}
                      className={`border-r border-b border-slate-200 p-0 ${incField(meta.y)}`}
                    >
                      <EditableCellInput
                        inputMode="numeric"
                        value={meta.y != null ? String(meta.y) : ''}
                        onCommit={(val) => onUpdateTruck(p, 'y', val)}
                        placeholder={isSold ? 'Vândută' : '2026'}
                        className="w-full bg-transparent px-2 py-2 font-mono-num focus:outline-2 focus:outline-slate-600"
                      />
                    </td>
                    <td
                      style={{ width: `${normatW}px`, minWidth: `${normatW}px`, maxWidth: `${normatW}px` }}
                      className={`border-r border-b border-slate-200 p-0 ${incField(meta.n)}`}
                    >
                      <EditableCellInput
                        inputMode="decimal"
                        value={meta.n != null ? String(meta.n) : ''}
                        onCommit={(val) => onUpdateTruck(p, 'n', val)}
                        placeholder={isSold ? 'Vândută' : '17.5'}
                        className="w-full bg-transparent px-2 py-2 font-mono-num font-semibold focus:outline-2 focus:outline-slate-600"
                      />
                    </td>
                    <td
                      style={{ width: `${deptW}px`, minWidth: `${deptW}px`, maxWidth: `${deptW}px` }}
                      className={`border-r border-b border-slate-200 p-0 ${incField(meta.d)}`}
                    >
                      <select
                        value={isAutoExclusionDept(meta.d) ? EXCLUSION_DEPARTMENT : meta.d || ''}
                        onChange={(e) => onUpdateTruck(p, 'd', e.target.value)}
                        className="w-full bg-transparent px-2 py-2 font-medium focus:outline-2 focus:outline-slate-600"
                      >
                        <option value="">{isSold ? 'Vândută' : '— Alege —'}</option>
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
                        <option value="ALT_CONSUM">ALT CONSUM</option>
                      </select>
                    </td>
                    <td
                      style={{ width: `${altW}px`, minWidth: `${altW}px`, maxWidth: `${altW}px` }}
                      className={`border-r border-b border-slate-200 px-1.5 py-1.5 text-center ${
                        isAltConsum ? 'bg-sky-50/70' : 'bg-white'
                      }`}
                    >
                      <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                        <input
                          type="checkbox"
                          checked={isAltConsum}
                          onChange={(e) => onToggleTruckAltConsum(p, e.target.checked)}
                          aria-label={`Aplică alt consum pentru ${p}`}
                          className="h-3.5 w-3.5 rounded border-slate-300 accent-sky-700"
                        />
                        {isAltConsum && (
                          <span className="text-[11px] font-semibold text-sky-800">Da</span>
                        )}
                      </label>
                    </td>
                    <td
                      style={{ width: `${vandW}px`, minWidth: `${vandW}px`, maxWidth: `${vandW}px` }}
                      className="border-r border-b border-slate-200 bg-white px-1.5 py-1.5 text-center"
                    >
                      <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                        <input
                          type="checkbox"
                          checked={isSold}
                          onChange={(e) => onToggleTruckSold(p, e.target.checked)}
                          aria-label={`Marchează ${p} ca vândută`}
                          className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
                        />
                        {isSold && (
                          <span className="text-[10px] font-semibold text-slate-600">Da</span>
                        )}
                      </label>
                    </td>
                    <td
                      style={{ width: `${exclW}px`, minWidth: `${exclW}px`, maxWidth: `${exclW}px` }}
                      className={`border-r border-b border-slate-200 px-1.5 py-1.5 text-center ${
                        isExcluded ? 'bg-red-50/70' : 'bg-white'
                      }`}
                    >
                      <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                        <input
                          type="checkbox"
                          checked={isExcluded}
                          onChange={(e) => onToggleTruckExcluded(p, e.target.checked)}
                          aria-label={`Exclude ${p} din calcul`}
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
                      className="border-b border-slate-200 bg-white px-1 py-1.5 text-center"
                    >
                      <button
                        type="button"
                        onClick={() => onDeleteTruck(p)}
                        className="rounded p-1 text-red-600 hover:bg-red-50"
                        title="Șterge camion"
                        aria-label={`Șterge camion ${p}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {/* Add new truck row */}
              <tr>
                <th
                  style={{ width: `${rowNumW}px`, minWidth: `${rowNumW}px`, maxWidth: `${rowNumW}px`, left: '0px' }}
                  className="sticky z-20 border-r border-b border-slate-200 bg-slate-100 px-1 py-1.5 text-center font-normal text-slate-500 font-mono-num"
                >
                  {filteredPlates.length + 2}
                </th>
                <td
                  style={{ width: `${getWidth('nr')}px`, minWidth: `${getWidth('nr')}px`, maxWidth: `${getWidth('nr')}px`, left: `${rowNumW}px` }}
                  className="sticky z-20 border-r border-b border-slate-200 bg-slate-50 p-0"
                >
                  <input
                    type="text"
                    value={newPlate}
                    onChange={(e) => setNewPlate(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddNew();
                      }
                    }}
                    onBlur={handleAddNew}
                    placeholder="+ camion nou"
                    className="w-full bg-transparent px-2 py-2 font-mono-num text-slate-800 placeholder:text-slate-400 focus:outline-2 focus:outline-slate-600"
                  />
                </td>
                <td className="border-r border-b border-slate-200 bg-slate-50" />
                <td className="border-r border-b border-slate-200 bg-slate-50" />
                <td className="border-r border-b border-slate-200 bg-slate-50" />
                <td className="border-r border-b border-slate-200 bg-slate-50" />
                <td className="border-r border-b border-slate-200 bg-slate-50" />
                <td className="border-r border-b border-slate-200 bg-slate-50" />
                <td className="border-b border-slate-200 bg-slate-50" />
              </tr>
            </tbody>
          </table>
        </DualScrollContainer>

        {filteredPlates.length > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-xs text-slate-600">
            <span className="font-mono-num">
              Afișate {visiblePlates.length} din {filteredPlates.length} camioane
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
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { ColumnFilterMap, GitsRecord } from '../types/fleet';
import { colLetter, fmtCell, GITS_HEADERS, norm, parseNum } from '../utils/fleetEngine';
import { exportGitsToPdf } from '../utils/exporters';
import { useResizableColumns } from '../hooks/useResizableColumns';
import { ColumnResizeHandle } from './ColumnResizeHandle';
import { DualScrollContainer } from './DualScrollContainer';
import { ColumnFilterHeader, matchColumnFilter } from './ColumnFilterHeader';

interface GitsTableViewProps {
  gits: GitsRecord[];
  searchQuery: string;
  onAddTrip: (trip: GitsRecord) => void;
  onDeleteTrip: (index: number) => void;
  onExportExcel: () => void;
  onGoToImport: () => void;
}

const GITS_KEYS: (keyof GitsRecord)[] = ['a', 'b', 'c', 'dp', 'ds', 'km', 'l', 'full', 'emp', 't'];
const STRING_COLS = new Set<keyof GitsRecord>(['a', 'b', 'c', 'dp', 'ds']);
const PAGE_SIZE = 100;

const DEFAULT_WIDTHS: Record<string, number> = {
  a: 96,
  b: 122,
  c: 114,
  dp: 84,
  ds: 84,
  km: 76,
  l: 78,
  full: 76,
  emp: 76,
  t: 78,
  act: 40,
};

export const GitsTableView: React.FC<GitsTableViewProps> = ({
  gits,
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

  const { getWidth, startResize, resetWidth } = useResizableColumns(
    'cf_cols_gits_v2',
    { _rowNum: 36, ...DEFAULT_WIDTHS },
    28
  );
  const rowNumW = getWidth('_rowNum', 36);
  const actW = getWidth('act', 40);
  const totalTableWidth =
    rowNumW + actW + GITS_KEYS.reduce((sum, key) => sum + getWidth(key), 0);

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
      if (q && !norm(`${row.a} ${row.b} ${row.c}`).includes(q)) return false;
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
    });
    setNewTrip({ a: '', b: '', c: '', dp: '', ds: '', km: '', l: '', full: '', emp: '', t: '' });
    setShowAddForm(false);
  };

  const activeFilterCount = Object.keys(colFilters).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Sheet GITS — Curse Brute ({gits.length})
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Afișate {filtered.length} curse · Coloane redimensionabile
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
          <div className="flex items-center gap-2">
            <input
              placeholder="Tonaj"
              inputMode="decimal"
              value={newTrip.t}
              onChange={(e) => setNewTrip((p) => ({ ...p, t: e.target.value }))}
              className="w-full rounded-md border border-slate-200 px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 transition-colors shrink-0"
            >
              Salvează
            </button>
          </div>
        </form>
      )}

      {gits.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
          <p className="text-sm text-slate-600">
            Foaia <span className="font-semibold">GITS</span> este goală. Importă fișierul sau restaurează un backup din tabul <span className="font-semibold">⚙ Import</span>.
          </p>
          <button
            type="button"
            onClick={onGoToImport}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-300" />
            <span>Importă Excel GITS</span>
          </button>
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
                        className={`relative border-r border-b border-slate-300 bg-slate-200 px-1.5 py-1.5 align-top font-sans text-[11px] font-bold text-slate-900 whitespace-normal break-words ${
                          i === 0 ? 'sticky z-40' : ''
                        }`}
                      >
                        <div className="pr-2 min-w-0">
                          <ColumnFilterHeader
                            label={h}
                            colKey={key}
                            kind={isStr ? 'set' : 'range'}
                            align={isStr ? 'left' : 'right'}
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
    </div>
  );
};

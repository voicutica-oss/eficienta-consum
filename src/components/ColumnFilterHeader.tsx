import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Filter, Search, X } from 'lucide-react';
import { ColumnFilterValue } from '../types/fleet';

interface ColumnFilterHeaderProps {
  label: string;
  colKey: string;
  kind: 'set' | 'range';
  align?: 'left' | 'right';
  tone?: 'light' | 'dark';
  uniqueValues?: string[];
  activeFilter?: ColumnFilterValue;
  onChangeFilter: (colKey: string, next: ColumnFilterValue | undefined) => void;
  sortKey?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (colKey: string) => void;
}

export const ColumnFilterHeader: React.FC<ColumnFilterHeaderProps> = ({
  label,
  colKey,
  kind,
  align = 'left',
  tone = 'light',
  uniqueValues = [],
  activeFilter,
  onChangeFilter,
  sortKey,
  sortDir,
  onSort,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [draftSelected, setDraftSelected] = useState<Set<string>>(new Set());
  const [draftMin, setDraftMin] = useState('');
  const [draftMax, setDraftMax] = useState('');

  const isFiltered = Boolean(activeFilter);
  const isSorted = sortKey === colKey;

  useEffect(() => {
    if (!open) return;

    if (kind === 'set') {
      if (activeFilter && activeFilter.type === 'set') {
        setDraftSelected(new Set(activeFilter.selected));
      } else {
        setDraftSelected(new Set(uniqueValues));
      }
      setSearchTerm('');
    } else {
      if (activeFilter && activeFilter.type === 'range') {
        setDraftMin(activeFilter.min !== undefined ? String(activeFilter.min) : '');
        setDraftMax(activeFilter.max !== undefined ? String(activeFilter.max) : '');
      } else {
        setDraftMin('');
        setDraftMax('');
      }
    }
  }, [open, kind, activeFilter, uniqueValues]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        popRef.current &&
        !popRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const popW = 260;
      const left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.left - 80));
      const top = Math.min(window.innerHeight - 320, rect.bottom + 6);
      setCoords({ top, left });
    }
    setOpen((v) => !v);
  };

  const filteredUnique = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return uniqueValues;
    return uniqueValues.filter((v) => v.toLowerCase().includes(q));
  }, [uniqueValues, searchTerm]);

  const applySet = () => {
    if (draftSelected.size === uniqueValues.length || draftSelected.size === 0) {
      if (draftSelected.size === 0) {
        onChangeFilter(colKey, { type: 'set', selected: [] });
      } else {
        onChangeFilter(colKey, undefined);
      }
    } else {
      onChangeFilter(colKey, { type: 'set', selected: Array.from(draftSelected) });
    }
    setOpen(false);
  };

  const applyRange = () => {
    const minVal = draftMin.trim() !== '' ? Number(draftMin) : undefined;
    const maxVal = draftMax.trim() !== '' ? Number(draftMax) : undefined;
    if (
      (minVal === undefined || Number.isNaN(minVal)) &&
      (maxVal === undefined || Number.isNaN(maxVal))
    ) {
      onChangeFilter(colKey, undefined);
    } else {
      onChangeFilter(colKey, {
        type: 'range',
        min: minVal !== undefined && !Number.isNaN(minVal) ? minVal : undefined,
        max: maxVal !== undefined && !Number.isNaN(maxVal) ? maxVal : undefined,
      });
    }
    setOpen(false);
  };

  const clearCol = () => {
    onChangeFilter(colKey, undefined);
    setOpen(false);
  };

  return (
    <div
      className={`flex items-start gap-1 w-full min-w-0 ${
        align === 'right' ? 'justify-end text-right' : 'justify-start text-left'
      }`}
    >
      {onSort ? (
        <button
          type="button"
          onClick={() => onSort(colKey)}
          className={`inline-flex items-start gap-1 min-w-0 whitespace-normal break-words leading-tight ${
            align === 'right' ? 'justify-end text-right' : 'justify-start text-left'
          } ${
            tone === 'dark' ? 'text-white hover:text-slate-200' : 'hover:text-slate-900'
          }`}
        >
          <span className="min-w-0 whitespace-normal break-words">{label}</span>
          {!isSorted ? (
            <ArrowUpDown
              className={`mt-0.5 h-3 w-3 shrink-0 ${
                tone === 'dark' ? 'text-slate-300' : 'text-slate-400'
              }`}
            />
          ) : sortDir === 'asc' ? (
            <ArrowUp
              className={`mt-0.5 h-3 w-3 shrink-0 ${
                tone === 'dark' ? 'text-white' : 'text-slate-900'
              }`}
            />
          ) : (
            <ArrowDown
              className={`mt-0.5 h-3 w-3 shrink-0 ${
                tone === 'dark' ? 'text-white' : 'text-slate-900'
              }`}
            />
          )}
        </button>
      ) : (
        <span className="min-w-0 whitespace-normal break-words leading-tight">{label}</span>
      )}

      <button
        ref={btnRef}
        type="button"
        onClick={toggleOpen}
        title={`Filtrează coloana ${label}`}
        aria-label={`Filtrează coloana ${label}`}
        className={`rounded p-1 transition-colors shrink-0 ${
          isFiltered
            ? 'bg-sky-100 text-sky-700 hover:bg-sky-200'
            : tone === 'dark'
              ? 'text-slate-200 hover:bg-slate-500/70 hover:text-white'
              : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700'
        }`}
      >
        <Filter className="h-3 w-3" />
      </button>

      {open && (
        <div
          ref={popRef}
          style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          className="fixed z-50 w-[260px] rounded-xl border border-slate-200 bg-white p-3 shadow-xl text-left font-normal"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2.5">
            <span className="text-xs font-semibold text-slate-800 truncate">{label}</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {kind === 'set' ? (
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Caută valoare..."
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-7 pr-2 text-xs text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => setDraftSelected(new Set(uniqueValues))}
                  className="font-medium text-sky-700 hover:underline"
                >
                  Selectează tot ({uniqueValues.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDraftSelected(new Set())}
                  className="font-medium text-slate-500 hover:underline"
                >
                  Deselectează
                </button>
              </div>

              <div className="max-h-44 overflow-y-auto space-y-1 border-y border-slate-100 py-1.5">
                {filteredUnique.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-slate-400">Niciun rezultat</div>
                ) : (
                  filteredUnique.map((val) => {
                    const checked = draftSelected.has(val);
                    return (
                      <label
                        key={val}
                        className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = new Set(draftSelected);
                            if (checked) next.delete(val);
                            else next.add(val);
                            setDraftSelected(next);
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900"
                        />
                        <span className="truncate">{val || '(Gol)'}</span>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={clearCol}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Resetează
                </button>
                <button
                  type="button"
                  onClick={applySet}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Aplică
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Minim
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={draftMin}
                    onChange={(e) => setDraftMin(e.target.value)}
                    placeholder="ex. 0"
                    className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Maxim
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={draftMax}
                    onChange={(e) => setDraftMax(e.target.value)}
                    placeholder="ex. 50"
                    className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={clearCol}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Resetează
                </button>
                <button
                  type="button"
                  onClick={applyRange}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  Aplică
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export function matchColumnFilter(
  value: string | number | null | undefined,
  filter: ColumnFilterValue | undefined
): boolean {
  if (!filter) return true;
  if (filter.type === 'set') {
    const str = String(value ?? '');
    return filter.selected.includes(str);
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (value === null || value === undefined || Number.isNaN(num)) {
    return false;
  }
  if (filter.min !== undefined && num < filter.min) return false;
  if (filter.max !== undefined && num > filter.max) return false;
  return true;
}

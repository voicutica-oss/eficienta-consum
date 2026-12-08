import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  singleLine?: boolean;
}

const EMPTY_VALUES: string[] = [];

function parseRangeInput(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

export const ColumnFilterHeader: React.FC<ColumnFilterHeaderProps> = ({
  label,
  colKey,
  kind,
  align = 'left',
  tone = 'light',
  uniqueValues = EMPTY_VALUES,
  activeFilter,
  onChangeFilter,
  sortKey,
  sortDir,
  onSort,
  singleLine = true,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 16,
    left: 12,
    width: 260,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [draftSelected, setDraftSelected] = useState<Set<string>>(new Set());
  const [draftMin, setDraftMin] = useState('');
  const [draftMax, setDraftMax] = useState('');

  const isFiltered = Boolean(activeFilter);
  const isSorted = sortKey === colKey;

  const syncDraftFromProps = useCallback(() => {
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
  }, [kind, activeFilter, uniqueValues]);

  const updatePosition = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vv = window.visualViewport;
    const vvLeft = vv?.offsetLeft ?? 0;
    const vvTop = vv?.offsetTop ?? 0;
    const vvWidth = vv?.width ?? document.documentElement.clientWidth ?? window.innerWidth;
    const vvHeight = vv?.height ?? document.documentElement.clientHeight ?? window.innerHeight;

    const popW = Math.min(272, Math.max(216, Math.round(vvWidth - 24)));
    const measuredH = popRef.current?.offsetHeight || (kind === 'set' ? 330 : 185);

    let left: number;
    if (vvWidth < 540) {
      left = vvLeft + Math.round((vvWidth - popW) / 2);
    } else {
      const preferredLeft = rect.left - 80;
      left = Math.min(vvLeft + vvWidth - popW - 12, Math.max(vvLeft + 12, preferredLeft));
    }

    let top = rect.bottom + 6;
    if (top + measuredH > vvTop + vvHeight - 12) {
      const aboveTop = rect.top - measuredH - 6;
      if (aboveTop >= vvTop + 12) {
        top = aboveTop;
      } else {
        top = Math.max(vvTop + 12, vvTop + vvHeight - measuredH - 12);
      }
    }
    top = Math.max(vvTop + 12, top);

    setCoords({ top: Math.round(top), left: Math.round(left), width: popW });
  }, [kind]);

  // Initialize draft values ONLY on the false -> true transition of `open`,
  // so parent re-renders while typing never wipe the user's input.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      syncDraftFromProps();
      updatePosition();
      requestAnimationFrame(updatePosition);
    }
    wasOpenRef.current = open;
  }, [open, syncDraftFromProps, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleReposition);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleReposition);
    vv?.addEventListener('scroll', handleReposition);

    return () => {
      document.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleReposition);
      vv?.removeEventListener('resize', handleReposition);
      vv?.removeEventListener('scroll', handleReposition);
    };
  }, [open, updatePosition]);

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open) {
      updatePosition();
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
    const minVal = parseRangeInput(draftMin);
    const maxVal = parseRangeInput(draftMax);
    if (minVal === undefined && maxVal === undefined) {
      onChangeFilter(colKey, undefined);
    } else {
      onChangeFilter(colKey, {
        type: 'range',
        min: minVal,
        max: maxVal,
      });
    }
    setOpen(false);
  };

  const clearCol = () => {
    onChangeFilter(colKey, undefined);
    setOpen(false);
  };

  const popoverPortal =
    open && typeof document !== 'undefined'
      ? createPortal(
          <>
            <div
              className="fixed inset-0 z-[9998] bg-slate-900/20 sm:bg-transparent"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
              }}
            />
            <div
              ref={popRef}
              role="dialog"
              aria-label={`Filtrează ${label}`}
              style={{
                top: `${coords.top}px`,
                left: `${coords.left}px`,
                width: `${coords.width}px`,
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="fixed z-[9999] rounded-xl border border-slate-200 bg-white p-3 shadow-2xl text-left font-sans font-normal text-slate-900 box-border"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2.5 gap-2">
                <span className="text-xs font-semibold text-slate-800 truncate">{label}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
                  aria-label="Închide"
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
                    <div className="min-w-0">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Minim
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draftMin}
                        onChange={(e) => setDraftMin(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            applyRange();
                          }
                        }}
                        placeholder="ex. 0"
                        className="w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        Maxim
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draftMax}
                        onChange={(e) => setDraftMax(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            applyRange();
                          }
                        }}
                        placeholder="ex. 50"
                        className="w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono-num text-slate-900 focus:border-sky-600 focus:outline-none"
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
          </>,
          document.body
        )
      : null;

  return (
    <div
      className={`flex items-center gap-1 w-full min-w-0 ${
        align === 'right' ? 'justify-end text-right' : 'justify-start text-left'
      }`}
    >
      {onSort ? (
        <button
          type="button"
          onClick={() => onSort(colKey)}
          title={label}
          className={`inline-flex items-center gap-1 min-w-0 leading-tight ${
            singleLine ? 'whitespace-nowrap' : 'whitespace-normal break-words'
          } ${align === 'right' ? 'justify-end text-right' : 'justify-start text-left'} ${
            tone === 'dark' ? 'text-white hover:text-slate-200' : 'hover:text-slate-900'
          }`}
        >
          <span className={`min-w-0 ${singleLine ? 'truncate whitespace-nowrap' : 'whitespace-normal break-words'}`}>
            {label}
          </span>
          {!isSorted ? (
            <ArrowUpDown
              className={`h-3 w-3 shrink-0 ${
                tone === 'dark' ? 'text-slate-300' : 'text-slate-400'
              }`}
            />
          ) : sortDir === 'asc' ? (
            <ArrowUp
              className={`h-3 w-3 shrink-0 ${
                tone === 'dark' ? 'text-white' : 'text-slate-900'
              }`}
            />
          ) : (
            <ArrowDown
              className={`h-3 w-3 shrink-0 ${
                tone === 'dark' ? 'text-white' : 'text-slate-900'
              }`}
            />
          )}
        </button>
      ) : (
        <span
          title={label}
          className={`min-w-0 leading-tight ${
            singleLine ? 'truncate whitespace-nowrap' : 'whitespace-normal break-words'
          }`}
        >
          {label}
        </span>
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

      {popoverPortal}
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
  if (value === null || value === undefined || value === '') {
    return false;
  }
  const num = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  if (Number.isNaN(num)) {
    return false;
  }
  if (filter.min !== undefined && num < filter.min) return false;
  if (filter.max !== undefined && num > filter.max) return false;
  return true;
}

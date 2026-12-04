import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown } from 'lucide-react';

interface MonthMultiSelectProps {
  availableMonths: { key: string; label: string }[];
  selectedMonths: string[];
  onChangeMonths: (months: string[]) => void;
  include2025?: boolean;
  onToggleInclude2025?: (next: boolean) => void;
}

export const MonthMultiSelect: React.FC<MonthMultiSelectProps> = ({
  availableMonths,
  selectedMonths,
  onChangeMonths,
  include2025 = false,
  onToggleInclude2025,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const { mainMonths, months2025 } = useMemo(() => {
    const main: { key: string; label: string }[] = [];
    const y25: { key: string; label: string }[] = [];
    for (const m of availableMonths) {
      if (m.key.startsWith('2025-')) y25.push(m);
      else main.push(m);
    }
    return { mainMonths: main, months2025: y25 };
  }, [availableMonths]);

  const has2025 = months2025.length > 0;
  const hasNon2025 = mainMonths.length > 0;
  const isAll = selectedMonths.includes('ALL') || selectedMonths.length === 0;

  const toggleMonth = (key: string) => {
    if (key === 'ALL') {
      onChangeMonths(['ALL']);
      return;
    }
    let next: string[];
    if (isAll) {
      next = [key];
    } else if (selectedMonths.includes(key)) {
      next = selectedMonths.filter((m) => m !== key);
      if (next.length === 0) next = ['ALL'];
    } else {
      next = [...selectedMonths, key].sort();
    }
    onChangeMonths(next);
  };

  const explicit2025Count = isAll
    ? 0
    : selectedMonths.filter((m) => m.startsWith('2025-')).length;

  const labelText = isAll
    ? has2025 && hasNon2025
      ? include2025
        ? 'Tot anul (+ 2025)'
        : 'Tot anul (fără 2025)'
      : 'Tot anul'
    : selectedMonths.length === 1
      ? availableMonths.find((m) => m.key === selectedMonths[0])?.label || selectedMonths[0]
      : `${selectedMonths.length} luni selectate`;

  const renderMonthButton = (m: { key: string; label: string }) => {
    const checked = !isAll && selectedMonths.includes(m.key);
    return (
      <button
        key={m.key}
        type="button"
        onClick={() => toggleMonth(m.key)}
        className={`flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
          checked ? 'bg-emerald-50 text-emerald-900 font-semibold' : 'text-slate-700 hover:bg-slate-50'
        }`}
      >
        <span className="truncate">{m.label}</span>
        {checked && <Check className="h-3.5 w-3.5 text-emerald-700 shrink-0" />}
      </button>
    );
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:bg-slate-50 transition-colors max-w-[210px]"
      >
        <Calendar className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
        <span className="truncate">{labelText}</span>
        <ChevronDown className="h-3 w-3 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-68 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl space-y-1">
          <button
            type="button"
            onClick={() => toggleMonth('ALL')}
            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              isAll ? 'bg-emerald-50 text-emerald-900' : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>
              {has2025 && hasNon2025 && !include2025
                ? 'Tot anul (fără 2025)'
                : 'Toate lunile (Tot anul)'}
            </span>
            {isAll && <Check className="h-3.5 w-3.5 text-emerald-700 shrink-0" />}
          </button>

          {has2025 && onToggleInclude2025 && (
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100/70">
              <span>Include și anul 2025</span>
              <input
                type="checkbox"
                checked={include2025}
                onChange={(e) => onToggleInclude2025(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
              />
            </label>
          )}

          <div className="my-1 border-t border-slate-100" />
          <div className="max-h-64 overflow-y-auto space-y-0.5">
            {mainMonths.map(renderMonthButton)}

            {months2025.length > 0 && (
              <>
                <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Anul 2025 {explicit2025Count > 0 ? `(${explicit2025Count} sel.)` : '(opțional)'}
                </div>
                {months2025.map(renderMonthButton)}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';

interface ChartMinKmControlProps {
  value: number;
  autoValue: number;
  monthCount: number;
  isCustom: boolean;
  onChange: (next: number) => void;
  onReset: () => void;
  label?: string;
}

export const ChartMinKmControl: React.FC<ChartMinKmControlProps> = ({
  value,
  autoValue,
  monthCount,
  isCustom,
  onChange,
  onReset,
  label = 'Min KM',
}) => {
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitDraft = (raw: string) => {
    if (raw.trim() === '') {
      onChange(0);
      setDraft('0');
      return;
    }
    const num = Number(raw);
    if (!Number.isNaN(num)) {
      const clamped = Math.max(0, Math.round(num));
      onChange(clamped);
      setDraft(String(clamped));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]">
      <span className="font-medium text-slate-600 whitespace-nowrap">{label} &ge;</span>
      <input
        type="number"
        min="0"
        step="1000"
        value={draft}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          if (raw.trim() !== '') {
            const num = Number(raw);
            if (!Number.isNaN(num) && num >= 0) {
              onChange(Math.round(num));
            }
          }
        }}
        onBlur={() => commitDraft(draft)}
        aria-label={`${label} minim kilometri`}
        className="w-20 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-right font-mono-num font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
      />
      <span className="font-mono-num text-slate-500">km</span>
      <span className="hidden sm:inline font-mono-num text-[10px] text-slate-400">
        ({monthCount}L)
      </span>
      {isCustom && (
        <button
          type="button"
          onClick={onReset}
          title={`Resetează la valoarea automată (${autoValue.toLocaleString('ro-RO')} km pentru ${monthCount} ${monthCount === 1 ? 'lună' : 'luni'})`}
          className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};

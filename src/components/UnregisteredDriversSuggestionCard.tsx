import React, { useState } from 'react';
import { ChevronDown, ChevronUp, UserCheck, UserPlus } from 'lucide-react';
import { UnregisteredDriverSuggestion } from '../types/fleet';

interface UnregisteredDriversSuggestionCardProps {
  drivers: UnregisteredDriverSuggestion[];
  departments: string[];
  onSaveDriver: (driverKey: string, department: string) => void;
  onSaveAllDrivers: (items: Array<{ driverKey: string; department: string }>) => void;
  contextLabel?: 'top' | 'soferi';
}

export const UnregisteredDriversSuggestionCard: React.FC<
  UnregisteredDriversSuggestionCardProps
> = ({
  drivers,
  departments,
  onSaveDriver,
  onSaveAllDrivers,
  contextLabel = 'top',
}) => {
  const [deptOverrides, setDeptOverrides] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(drivers.length <= 5);

  if (drivers.length === 0) return null;

  const getChosenDept = (d: UnregisteredDriverSuggestion) =>
    deptOverrides[d.driverKey] || d.suggestedDept || 'EXTERN';

  const visibleDrivers = expanded ? drivers : drivers.slice(0, 4);

  return (
    <section
      data-pdf-hide="true"
      className="rounded-2xl border border-amber-200/90 bg-amber-50/75 p-4 space-y-3"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-800 shrink-0">
            <UserPlus className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-xs sm:text-sm font-bold text-amber-950">
              {drivers.length}{' '}
              {drivers.length === 1
                ? 'șofer găsit în curse nu este salvat în lista ȘOFERI'
                : 'șoferi găsiți în curse nu sunt salvați în lista ȘOFERI'}
            </h3>
            <p className="text-[11px] text-amber-900/80">
              {contextLabel === 'top'
                ? 'Șoferii care nu sunt salvați în lista ȘOFERI nu intră automat în Top. Salvează-i mai jos dacă vrei să apară în clasamente.'
                : 'Acești șoferi apar în fișierele Volvo / GITS și sunt excluși din Top până nu îi salvezi în lista ȘOFERI.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onSaveAllDrivers(
                drivers.map((d) => ({
                  driverKey: d.driverKey,
                  department: getChosenDept(d),
                }))
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>Salvează toți ({drivers.length})</span>
          </button>

          {drivers.length > 4 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100/60"
            >
              <span>{expanded ? 'Restrânge' : `Vezi toți (${drivers.length})`}</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {visibleDrivers.map((d) => {
          const chosen = getChosenDept(d);
          const totalKm = d.kmVolvo > 0 ? d.kmVolvo : d.kmGits;
          return (
            <div
              key={d.driverKey}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-900 truncate">{d.driverKey}</div>
                <div className="text-[11px] text-slate-500 font-mono-num truncate">
                  {d.sources.join(' + ')}
                  {d.trucks.length > 0 ? ` · ${d.trucks.slice(0, 2).join(', ')}` : ''}
                  {totalKm > 0 ? ` · ${totalKm.toLocaleString('ro-RO')} km` : ''}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <select
                  value={chosen}
                  onChange={(e) =>
                    setDeptOverrides((prev) => ({
                      ...prev,
                      [d.driverKey]: e.target.value,
                    }))
                  }
                  aria-label={`Departament pentru ${d.driverKey}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-800 focus:border-emerald-700 focus:bg-white focus:outline-none"
                >
                  {departments.map((dep) => (
                    <option key={dep} value={dep}>
                      {dep}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onSaveDriver(d.driverKey, chosen)}
                  className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
                >
                  Salvează
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

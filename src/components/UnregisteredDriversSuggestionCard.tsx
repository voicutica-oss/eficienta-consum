import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, UserCheck, UserPlus } from 'lucide-react';
import {
  DriverDeptMap,
  QuickSaveDriverInput,
  UnregisteredDriverSuggestion,
} from '../types/fleet';
import { EXCLUSION_DEPARTMENT, isAutoExclusionDept, norm } from '../utils/fleetEngine';

interface UnregisteredDriversSuggestionCardProps {
  drivers: UnregisteredDriverSuggestion[];
  departments: string[];
  registeredDeptMap?: DriverDeptMap;
  onSaveDriver: (item: QuickSaveDriverInput) => void;
  onSaveAllDrivers: (items: QuickSaveDriverInput[]) => void;
  contextLabel?: 'top' | 'soferi';
}

export const UnregisteredDriversSuggestionCard: React.FC<
  UnregisteredDriversSuggestionCardProps
> = ({
  drivers,
  departments,
  registeredDeptMap = {},
  onSaveDriver,
  onSaveAllDrivers,
  contextLabel = 'top',
}) => {
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>({});
  const [deptOverrides, setDeptOverrides] = useState<Record<string, string>>({});
  const [liquidatedOverrides, setLiquidatedOverrides] = useState<Record<string, boolean>>({});
  const [excludedOverrides, setExcludedOverrides] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState(drivers.length <= 5);
  const datalistId = useId();

  const existingDriverNames = useMemo(
    () => Object.keys(registeredDeptMap).sort((a, b) => a.localeCompare(b)),
    [registeredDeptMap]
  );

  if (drivers.length === 0) return null;

  const getEditedName = (d: UnregisteredDriverSuggestion) =>
    nameOverrides[d.driverKey] !== undefined ? nameOverrides[d.driverKey] : d.driverKey;

  const getChosenDept = (d: UnregisteredDriverSuggestion) => {
    if (deptOverrides[d.driverKey]) return deptOverrides[d.driverKey];
    const normalizedEdited = norm(getEditedName(d));
    if (normalizedEdited && registeredDeptMap[normalizedEdited]) {
      return registeredDeptMap[normalizedEdited];
    }
    return d.suggestedDept || 'EXTERN';
  };

  const clearOverridesForKey = (driverKey: string) => {
    setNameOverrides((prev) => {
      if (!(driverKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[driverKey];
      return copy;
    });
    setDeptOverrides((prev) => {
      if (!(driverKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[driverKey];
      return copy;
    });
    setLiquidatedOverrides((prev) => {
      if (!(driverKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[driverKey];
      return copy;
    });
    setExcludedOverrides((prev) => {
      if (!(driverKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[driverKey];
      return copy;
    });
  };

  const buildPayload = (d: UnregisteredDriverSuggestion): QuickSaveDriverInput => {
    const edited = getEditedName(d);
    const normalizedEdited = norm(edited);
    const chosenDept = getChosenDept(d);
    return {
      driverKey: d.driverKey,
      department: chosenDept,
      newName: normalizedEdited && normalizedEdited !== d.driverKey ? edited : undefined,
      liquidated: Boolean(liquidatedOverrides[d.driverKey]),
      excluded: Boolean(excludedOverrides[d.driverKey]) || isAutoExclusionDept(chosenDept),
    };
  };

  const handleSaveOne = (d: UnregisteredDriverSuggestion) => {
    const edited = getEditedName(d);
    const normalizedEdited = norm(edited);
    if (!normalizedEdited) return;
    onSaveDriver(buildPayload(d));
    clearOverridesForKey(d.driverKey);
  };

  const handleSaveAll = () => {
    const items = drivers
      .map((d) => buildPayload(d))
      .filter((item) => Boolean(norm(item.newName || item.driverKey)));
    if (items.length === 0) return;
    onSaveAllDrivers(items);
    setNameOverrides({});
    setDeptOverrides({});
    setLiquidatedOverrides({});
    setExcludedOverrides({});
  };

  const visibleDrivers = expanded ? drivers : drivers.slice(0, 4);

  return (
    <section
      data-pdf-hide="true"
      className="rounded-2xl border border-amber-200/90 bg-amber-50/75 p-4 space-y-3"
    >
      {existingDriverNames.length > 0 && (
        <datalist id={datalistId}>
          {existingDriverNames.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      )}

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
                ? 'Poți edita numele (se actualizează și pe cursele din Foi Parcurs), departamentul sau bifa Lichidat / Exclus din calcul, apoi apasă Salvează.'
                : 'Poți edita numele (se schimbă și pe cursele din foaia Foi Parcurs), departamentul sau bifa Lichidat / Exclus din calcul, apoi Salvează.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSaveAll}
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {visibleDrivers.map((d) => {
          const editedName = getEditedName(d);
          const normalizedEdited = norm(editedName);
          const isRenamed = Boolean(normalizedEdited) && normalizedEdited !== d.driverKey;
          const matchesExisting =
            isRenamed && Boolean(registeredDeptMap[normalizedEdited]);
          const chosen = getChosenDept(d);
          const isLiquidated = Boolean(liquidatedOverrides[d.driverKey]);
          const isExcluded = Boolean(excludedOverrides[d.driverKey]) || isAutoExclusionDept(chosen);
          const totalKm = d.kmVolvo > 0 ? d.kmVolvo : d.kmGits;

          return (
            <div
              key={d.driverKey}
              className={`flex flex-col gap-2 rounded-xl border px-3 py-2.5 text-xs transition-colors ${
                isExcluded
                  ? 'border-red-200 bg-red-50/40'
                  : isLiquidated
                    ? 'border-amber-300 bg-amber-50/50'
                    : 'border-amber-200/80 bg-white'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="relative flex items-center">
                  <Pencil className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
                  <input
                    type="text"
                    list={existingDriverNames.length > 0 ? datalistId : undefined}
                    value={editedName}
                    onChange={(e) =>
                      setNameOverrides((prev) => ({
                        ...prev,
                        [d.driverKey]: e.target.value,
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveOne(d);
                      }
                    }}
                    placeholder="Nume șofer..."
                    aria-label={`Editează nume pentru ${d.driverKey}`}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50/80 py-1 pl-6 pr-2 text-xs font-semibold text-slate-900 uppercase placeholder:normal-case focus:border-emerald-700 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="text-[11px] text-slate-500 font-mono-num truncate">
                  {d.sources.join(' + ')}
                  {d.trucks.length > 0 ? ` · ${d.trucks.slice(0, 2).join(', ')}` : ''}
                  {totalKm > 0 ? ` · ${totalKm.toLocaleString('ro-RO')} km` : ''}
                </div>
                {isRenamed && (
                  <div className="text-[10px] font-medium text-emerald-700 truncate">
                    {matchesExisting
                      ? `Va înlocui „${d.driverKey}” în Foi Parcurs cu șoferul existent „${normalizedEdited}”`
                      : `Va actualiza cursele Foi Parcurs: „${d.driverKey}” → „${normalizedEdited}”`}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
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
                    {!departments.includes(EXCLUSION_DEPARTMENT) && (
                      <option value={EXCLUSION_DEPARTMENT}>
                        EXCLUS (Exclus din calcul)
                      </option>
                    )}
                  </select>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={isLiquidated}
                      onChange={(e) =>
                        setLiquidatedOverrides((prev) => ({
                          ...prev,
                          [d.driverKey]: e.target.checked,
                        }))
                      }
                      aria-label={`Marchează ${d.driverKey} ca lichidat`}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-amber-600"
                    />
                    <span className={isLiquidated ? 'font-semibold text-amber-800' : ''}>
                      Lichidat
                    </span>
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                    <input
                      type="checkbox"
                      checked={isExcluded}
                      onChange={(e) =>
                        setExcludedOverrides((prev) => ({
                          ...prev,
                          [d.driverKey]: e.target.checked,
                        }))
                      }
                      aria-label={`Exclude ${d.driverKey} din calcul`}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-red-700"
                    />
                    <span className={isExcluded ? 'font-semibold text-red-700' : ''}>
                      Exclus din calcul
                    </span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={!normalizedEdited}
                  onClick={() => handleSaveOne(d)}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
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

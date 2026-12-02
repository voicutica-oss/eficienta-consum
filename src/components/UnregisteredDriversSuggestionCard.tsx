import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, UserCheck, UserPlus } from 'lucide-react';
import { DriverDeptMap, UnregisteredDriverSuggestion } from '../types/fleet';
import { norm } from '../utils/fleetEngine';

interface UnregisteredDriversSuggestionCardProps {
  drivers: UnregisteredDriverSuggestion[];
  departments: string[];
  registeredDeptMap?: DriverDeptMap;
  onSaveDriver: (driverKey: string, department: string, newName?: string) => void;
  onSaveAllDrivers: (
    items: Array<{ driverKey: string; department: string; newName?: string }>
  ) => void;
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

  const handleSaveOne = (d: UnregisteredDriverSuggestion) => {
    const edited = getEditedName(d);
    const normalizedEdited = norm(edited);
    if (!normalizedEdited) return;
    const chosenDept = getChosenDept(d);

    onSaveDriver(
      d.driverKey,
      chosenDept,
      normalizedEdited !== d.driverKey ? edited : undefined
    );

    setNameOverrides((prev) => {
      if (!(d.driverKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[d.driverKey];
      return copy;
    });
    setDeptOverrides((prev) => {
      if (!(d.driverKey in prev)) return prev;
      const copy = { ...prev };
      delete copy[d.driverKey];
      return copy;
    });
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
                ? 'Poți edita direct numele (se actualizează și pe cursele din GITS) sau departamentul, apoi apasă Salvează pentru a intra în Top.'
                : 'Poți edita numele (se schimbă și pe cursele din sheet GITS) sau departamentul, apoi apasă Salvează în lista ȘOFERI.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onSaveAllDrivers(
                drivers
                  .map((d) => {
                    const edited = getEditedName(d);
                    const normalizedEdited = norm(edited);
                    return {
                      driverKey: d.driverKey,
                      department: getChosenDept(d),
                      newName:
                        normalizedEdited && normalizedEdited !== d.driverKey
                          ? edited
                          : undefined,
                    };
                  })
                  .filter((item) => Boolean(norm(item.newName || item.driverKey)))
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
          const editedName = getEditedName(d);
          const normalizedEdited = norm(editedName);
          const isRenamed = Boolean(normalizedEdited) && normalizedEdited !== d.driverKey;
          const matchesExisting =
            isRenamed && Boolean(registeredDeptMap[normalizedEdited]);
          const chosen = getChosenDept(d);
          const totalKm = d.kmVolvo > 0 ? d.kmVolvo : d.kmGits;

          return (
            <div
              key={d.driverKey}
              className="flex flex-col gap-2 rounded-xl border border-amber-200/80 bg-white px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1">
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
                      ? `Va înlocui „${d.driverKey}” în GITS cu șoferul existent „${normalizedEdited}”`
                      : `Va actualiza cursele GITS: „${d.driverKey}” → „${normalizedEdited}”`}
                  </div>
                )}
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
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-800 focus:border-emerald-700 focus:bg-white focus:outline-none"
                >
                  {departments.map((dep) => (
                    <option key={dep} value={dep}>
                      {dep}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!normalizedEdited}
                  onClick={() => handleSaveOne(d)}
                  className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 transition-colors whitespace-nowrap"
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

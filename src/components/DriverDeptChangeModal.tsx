import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Fuel,
  Truck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  DriverDeptChangePrompt,
  DriverDeptChangeResolution,
  FleetTruckMap,
  NormRulesConfig,
} from '../types/fleet';
import {
  EXCLUSION_DEPARTMENT,
  fmtRo,
  isNonOperationalDept,
  lookupNormForDeptOnTruck,
  plate,
} from '../utils/fleetEngine';

type DeptChoiceMode = 'truck_to_driver' | 'driver_to_truck' | 'keep_separate' | 'custom';

interface PromptItemState {
  mode: DeptChoiceMode;
  driverDept: string;
  truckDept: string;
  tripCalcDept: string;
  effectiveDate: string;
}

interface DriverPromptGroup {
  driverKey: string;
  items: DriverDeptChangePrompt[];
  fromDept: string;
  toDepts: string[];
  primaryToDept: string;
  plates: string[];
  prevPlates: string[];
  totalKm: number;
  hasTrips: boolean;
  driverNormL100: number | null;
  truckNormL100: number | null;
  isTruckSwitch: boolean;
}

interface DriverDeptChangeModalProps {
  prompts: DriverDeptChangePrompt[];
  departments: string[];
  fleet?: FleetTruckMap;
  normRules?: NormRulesConfig;
  onConfirm: (resolutions: DriverDeptChangeResolution[], allPromptIds: string[]) => void;
  onDismissAll: (allPromptIds: string[]) => void;
}

export const DriverDeptChangeModal: React.FC<DriverDeptChangeModalProps> = ({
  prompts,
  departments,
  fleet,
  normRules,
  onConfirm,
  onDismissAll,
}) => {
  const [itemStates, setItemStates] = useState<Record<string, PromptItemState>>({});
  const [expandedDrivers, setExpandedDrivers] = useState<Record<string, boolean>>({});

  const selectableDepartments = useMemo(() => {
    const list = [...departments];
    if (!list.includes(EXCLUSION_DEPARTMENT)) {
      list.push(EXCLUSION_DEPARTMENT);
    }
    return list;
  }, [departments]);

  const operationalDepartments = useMemo(
    () => departments.filter((d) => !isNonOperationalDept(d)),
    [departments]
  );

  useEffect(() => {
    const next: Record<string, PromptItemState> = {};
    for (const p of prompts) {
      const isTripMismatch = p.kind === 'trip_mismatch';
      next[p.id] = {
        mode: isTripMismatch ? 'keep_separate' : 'truck_to_driver',
        driverDept: p.fromDept,
        truckDept: isTripMismatch ? p.toDept : p.fromDept,
        tripCalcDept: p.fromDept,
        effectiveDate: p.effectiveDate || new Date().toISOString().slice(0, 10),
      };
    }
    setItemStates(next);
    setExpandedDrivers({});
  }, [prompts]);

  const driverGroups = useMemo<DriverPromptGroup[]>(() => {
    const byDriver = new Map<string, DriverDeptChangePrompt[]>();
    for (const p of prompts) {
      const arr = byDriver.get(p.driverKey) || [];
      arr.push(p);
      byDriver.set(p.driverKey, arr);
    }

    const groups: DriverPromptGroup[] = [];
    for (const [driverKey, items] of byDriver.entries()) {
      const plates = Array.from(new Set(items.map((i) => i.newPlate).filter(Boolean)));
      const prevPlates = Array.from(
        new Set(items.map((i) => i.prevPlate).filter((pl) => pl && !plates.includes(pl)))
      );
      const toDepts = Array.from(new Set(items.map((i) => i.toDept).filter(Boolean)));
      const totalKm = items.reduce((s, i) => s + (i.tripKm || 0), 0);
      const driverNorm = items.find((i) => i.driverNormL100 != null)?.driverNormL100 ?? null;
      const truckNorm =
        toDepts.length === 1
          ? (items.find((i) => i.truckNormL100 != null)?.truckNormL100 ?? null)
          : null;

      groups.push({
        driverKey,
        items,
        fromDept: items[0].fromDept,
        toDepts,
        primaryToDept: toDepts[0] || items[0].toDept,
        plates,
        prevPlates,
        totalKm,
        hasTrips: items.some((i) => Boolean(i.tripKey)),
        driverNormL100: driverNorm,
        truckNormL100: truckNorm,
        isTruckSwitch: items.some(
          (i) => i.kind === 'truck_switch' && i.prevPlate && i.prevPlate !== i.newPlate
        ),
      });
    }

    groups.sort((a, b) => a.driverKey.localeCompare(b.driverKey));
    return groups;
  }, [prompts]);

  if (prompts.length === 0) return null;

  const allIds = prompts.map((p) => p.id);

  const defaultStateForPrompt = (p: DriverDeptChangePrompt): PromptItemState => ({
    mode: 'keep_separate',
    driverDept: p.fromDept,
    truckDept: p.toDept,
    tripCalcDept: p.fromDept,
    effectiveDate: p.effectiveDate || new Date().toISOString().slice(0, 10),
  });

  const deriveMode = (p: DriverDeptChangePrompt, dDept: string, tDept: string): DeptChoiceMode => {
    if (dDept === p.fromDept && tDept === p.fromDept) return 'truck_to_driver';
    if (dDept === p.toDept && tDept === p.toDept) return 'driver_to_truck';
    if (dDept === p.fromDept && tDept === p.toDept) return 'keep_separate';
    return 'custom';
  };

  const applyDeptModeToItems = (
    targetItems: DriverDeptChangePrompt[],
    mode: DeptChoiceMode
  ) => {
    setItemStates((prev) => {
      const next: Record<string, PromptItemState> = { ...prev };
      for (const p of targetItems) {
        const cur = next[p.id] || defaultStateForPrompt(p);
        if (mode === 'truck_to_driver') {
          next[p.id] = {
            ...cur,
            mode,
            driverDept: p.fromDept,
            truckDept: p.fromDept,
            tripCalcDept: p.fromDept,
          };
        } else if (mode === 'driver_to_truck') {
          next[p.id] = {
            ...cur,
            mode,
            driverDept: p.toDept,
            truckDept: p.toDept,
            tripCalcDept: p.toDept,
          };
        } else if (mode === 'keep_separate') {
          next[p.id] = {
            ...cur,
            mode,
            driverDept: p.fromDept,
            truckDept: p.toDept,
          };
        } else {
          next[p.id] = { ...cur, mode: 'custom' };
        }
      }
      return next;
    });
  };

  const applyTripCalcToItems = (
    targetItems: DriverDeptChangePrompt[],
    source: 'driver' | 'truck' | string
  ) => {
    setItemStates((prev) => {
      const next: Record<string, PromptItemState> = { ...prev };
      for (const p of targetItems) {
        const cur = next[p.id] || defaultStateForPrompt(p);
        const val =
          source === 'driver' ? p.fromDept : source === 'truck' ? p.toDept : source;
        next[p.id] = { ...cur, tripCalcDept: val };
      }
      return next;
    });
  };

  const updateGroupFields = (
    targetItems: DriverDeptChangePrompt[],
    patch: {
      driverDept?: string;
      truckDept?: string;
      tripCalcDept?: string;
      effectiveDate?: string;
    }
  ) => {
    setItemStates((prev) => {
      const next: Record<string, PromptItemState> = { ...prev };
      for (const p of targetItems) {
        const cur = next[p.id] || defaultStateForPrompt(p);
        const dDept = patch.driverDept ?? cur.driverDept;
        const tDept = patch.truckDept ?? cur.truckDept;
        next[p.id] = {
          ...cur,
          driverDept: dDept,
          truckDept: tDept,
          tripCalcDept: patch.tripCalcDept ?? cur.tripCalcDept,
          effectiveDate: patch.effectiveDate ?? cur.effectiveDate,
          mode: deriveMode(p, dDept, tDept),
        };
      }
      return next;
    });
  };

  const buildResolutions = (): DriverDeptChangeResolution[] => {
    const out: DriverDeptChangeResolution[] = [];
    for (const p of prompts) {
      const st = itemStates[p.id];
      if (!st) continue;
      const driverChanged = st.driverDept !== p.fromDept;
      const truckChanged = st.truckDept !== p.toDept;
      const hasTripChoice = Boolean(p.tripKey && st.tripCalcDept);
      if (!driverChanged && !truckChanged && !hasTripChoice) continue;
      out.push({
        promptId: p.id,
        driverKey: p.driverKey,
        newPlate: p.newPlate,
        tripKey: p.tripKey,
        targetTripCalcDept: hasTripChoice ? st.tripCalcDept : undefined,
        targetDriverDept: driverChanged ? st.driverDept : undefined,
        targetTruckDept: truckChanged ? st.truckDept : undefined,
        effectiveDate: st.effectiveDate || p.effectiveDate || new Date().toISOString().slice(0, 10),
      });
    }
    return out;
  };

  const resolutions = buildResolutions();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-slate-50/70">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Departament Șofer vs. Camion &amp; Consum Normat Cursă
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              {driverGroups.length === 1
                ? `${driverGroups[0].items.length === 1 ? '1 cursă' : `${driverGroups[0].items.length} curse`} pentru ${driverGroups[0].driverKey}. Alege dacă modificarea rămâne doar pe cursă/curse sau dacă se mută mașina ori șoferul.`
                : `${prompts.length} curse / schimbări grupate pe ${driverGroups.length} șoferi. Setează rapid pentru fiecare șofer consumul pe curse și departamentul mașinii/șoferului.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onDismissAll(allIds)}
            aria-label="Închide fără modificări"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {prompts.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-[11px]">
            <span className="font-semibold text-slate-600 mr-1">La toți șoferii:</span>
            <button
              type="button"
              onClick={() => applyTripCalcToItems(prompts, 'driver')}
              className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-50"
            >
              Curse: Consum Șofer
            </button>
            <button
              type="button"
              onClick={() => applyTripCalcToItems(prompts, 'truck')}
              className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-50"
            >
              Curse: Consum Camion
            </button>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={() => applyDeptModeToItems(prompts, 'keep_separate')}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
            >
              Doar pe curse (Dept. neschimbate)
            </button>
            <button
              type="button"
              onClick={() => applyDeptModeToItems(prompts, 'truck_to_driver')}
              className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              Mută mașinile după șofer
            </button>
            <button
              type="button"
              onClick={() => applyDeptModeToItems(prompts, 'driver_to_truck')}
              className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-50"
            >
              Mută șoferii după mașină
            </button>
          </div>
        )}

        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {driverGroups.map((group) => {
            const firstItem = group.items[0];
            const firstSt = itemStates[firstItem.id] || defaultStateForPrompt(firstItem);

            const allSameMode = group.items.every(
              (i) => (itemStates[i.id]?.mode || firstSt.mode) === firstSt.mode
            );
            const activeMode = allSameMode ? firstSt.mode : 'custom';

            const allDriverDeptSame = group.items.every(
              (i) => (itemStates[i.id]?.driverDept || firstSt.driverDept) === firstSt.driverDept
            );
            const allTruckDeptSame = group.items.every(
              (i) => (itemStates[i.id]?.truckDept || firstSt.truckDept) === firstSt.truckDept
            );

            const tripItems = group.items.filter((i) => Boolean(i.tripKey));
            const allUseDriverCalc =
              tripItems.length > 0 &&
              tripItems.every((i) => itemStates[i.id]?.tripCalcDept === i.fromDept);
            const allUseTruckCalc =
              tripItems.length > 0 &&
              tripItems.every((i) => itemStates[i.id]?.tripCalcDept === i.toDept);
            const firstCalc = tripItems[0]
              ? itemStates[tripItems[0].id]?.tripCalcDept || tripItems[0].fromDept
              : firstItem.fromDept;
            const allSameCustomCalc =
              tripItems.length > 0 &&
              tripItems.every((i) => itemStates[i.id]?.tripCalcDept === firstCalc);

            const anyDriverChanged = group.items.some(
              (i) => (itemStates[i.id]?.driverDept ?? i.fromDept) !== i.fromDept
            );
            const anyTruckChanged = group.items.some(
              (i) => (itemStates[i.id]?.truckDept ?? i.toDept) !== i.toDept
            );
            const bothSharedValue =
              allDriverDeptSame &&
              allTruckDeptSame &&
              firstSt.driverDept === firstSt.truckDept
                ? firstSt.driverDept
                : '';

            const isExpanded = Boolean(expandedDrivers[group.driverKey]);

            return (
              <div
                key={group.driverKey}
                className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-2xs space-y-3"
              >
                {/* Driver Group Header */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900 break-words">
                        <Users className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        {group.driverKey}
                      </span>
                      <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        {group.isTruckSwitch ? 'Schimbare camion' : 'Șofer ≠ Camion'}
                      </span>
                      {group.items.length > 1 && (
                        <span className="rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white font-mono-num">
                          {group.items.length} curse
                          {group.totalKm > 0
                            ? ` · ${group.totalKm.toLocaleString('ro-RO')} km`
                            : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 font-mono-num">
                      {group.isTruckSwitch && group.prevPlates.length > 0 && (
                        <>
                          {group.prevPlates.map((pl) => (
                            <span
                              key={pl}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-200 px-2 py-0.5 font-semibold text-slate-700"
                            >
                              <Truck className="h-3 w-3 text-slate-400" />
                              {pl}
                            </span>
                          ))}
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                        </>
                      )}
                      {group.plates.map((pl) => (
                        <span
                          key={pl}
                          className="inline-flex items-center gap-1 rounded-md bg-slate-50 border border-slate-300 px-2 py-0.5 font-bold text-slate-900"
                        >
                          <Truck className="h-3 w-3 text-emerald-700" />
                          {pl}
                        </span>
                      ))}
                      {group.items.length === 1 && firstItem.tripDateLabel && (
                        <span className="text-[11px] text-slate-600">
                          · Cursa: <strong className="text-slate-800">{firstItem.tripDateLabel}</strong>
                          {firstItem.tripKm != null && firstItem.tripKm > 0
                            ? ` (${firstItem.tripKm.toLocaleString('ro-RO')} km)`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] shrink-0">
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                      Șofer: <strong className="text-slate-900">{group.fromDept}</strong>
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                      {group.plates.length > 1 ? 'Camioane' : 'Camion'}:{' '}
                      <strong className="text-slate-900">{group.toDepts.join(', ')}</strong>
                    </span>
                  </div>
                </div>

                {/* Group Per-Trip Consumption Calculation Choice */}
                {group.hasTrips && (
                  <div className="rounded-xl border border-amber-200/90 bg-amber-50/55 p-2.5 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-950">
                      <Fuel className="h-3.5 w-3.5 text-amber-700" />
                      <span>
                        {group.items.length === 1
                          ? 'Cu ce consum normat calculăm această cursă?'
                          : `Cu ce consum normat calculăm cele ${tripItems.length} curse ale șoferului?`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => applyTripCalcToItems(group.items, 'driver')}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          allUseDriverCalc
                            ? 'border-amber-600 bg-white text-amber-950 shadow-2xs'
                            : 'border-amber-200/80 bg-white/60 text-slate-700 hover:bg-white'
                        }`}
                      >
                        {allUseDriverCalc && <Check className="h-3.5 w-3.5 text-amber-700" />}
                        <span>
                          Consum {group.fromDept} (șofer)
                          {group.driverNormL100 != null
                            ? ` · ${fmtRo(group.driverNormL100, 1)} L/100`
                            : ''}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => applyTripCalcToItems(group.items, 'truck')}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                          allUseTruckCalc
                            ? 'border-amber-600 bg-white text-amber-950 shadow-2xs'
                            : 'border-amber-200/80 bg-white/60 text-slate-700 hover:bg-white'
                        }`}
                      >
                        {allUseTruckCalc && <Check className="h-3.5 w-3.5 text-amber-700" />}
                        <span>
                          {group.toDepts.length === 1
                            ? `Consum ${group.primaryToDept} (camion)`
                            : 'Consum camion (per mașină)'}
                          {group.truckNormL100 != null
                            ? ` · ${fmtRo(group.truckNormL100, 1)} L/100`
                            : ''}
                        </span>
                      </button>

                      <select
                        value={allSameCustomCalc ? firstCalc : '__mixed__'}
                        onChange={(e) => {
                          if (e.target.value !== '__mixed__') {
                            applyTripCalcToItems(group.items, e.target.value);
                          }
                        }}
                        aria-label={`Alt departament calcul curse pentru ${group.driverKey}`}
                        className="rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-amber-600 focus:outline-none"
                      >
                        {!allSameCustomCalc && (
                          <option value="__mixed__" disabled>
                            Mixt (per cursă)
                          </option>
                        )}
                        {operationalDepartments.map((d) => (
                          <option key={d} value={d}>
                            Calcul: {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* 4 Quick Modes for Driver & Truck Departments */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => applyDeptModeToItems(group.items, 'keep_separate')}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      activeMode === 'keep_separate'
                        ? 'border-slate-700 bg-slate-100 text-slate-900'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-bold">
                      <span>
                        {group.hasTrips
                          ? group.items.length === 1
                            ? 'Doar pe această cursă'
                            : 'Doar pe aceste curse'
                          : 'Rămân separați'}
                      </span>
                      {activeMode === 'keep_separate' && (
                        <Check className="h-3.5 w-3.5 text-slate-800 shrink-0" />
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] leading-tight opacity-85">
                      Șofer {group.fromDept} / Camion {group.toDepts.join(', ')} (neschimbate)
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyDeptModeToItems(group.items, 'truck_to_driver')}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      activeMode === 'truck_to_driver'
                        ? 'border-emerald-500 bg-emerald-50/70 text-emerald-950'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-bold">
                      <span>
                        {group.plates.length > 1 ? 'Mută mașinile' : 'Mută mașina'} → {group.fromDept}
                      </span>
                      {activeMode === 'truck_to_driver' && (
                        <Check className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] leading-tight opacity-85">
                      Camionul trece pe dept. șoferului
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyDeptModeToItems(group.items, 'driver_to_truck')}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      activeMode === 'driver_to_truck'
                        ? 'border-sky-500 bg-sky-50/70 text-sky-950'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-bold">
                      <span>
                        Mută șoferul →{' '}
                        {group.toDepts.length === 1 ? group.primaryToDept : 'Camion'}
                      </span>
                      {activeMode === 'driver_to_truck' && (
                        <Check className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] leading-tight opacity-85">
                      Mașina rămâne {group.toDepts.join(', ')}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyDeptModeToItems(group.items, 'custom')}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                      activeMode === 'custom'
                        ? 'border-amber-500 bg-amber-50/70 text-amber-950'
                        : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs font-bold">
                      <span>Mută amândoi / Altul</span>
                      {activeMode === 'custom' && (
                        <Check className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] leading-tight opacity-85">
                      Alege departamentul dorit
                    </div>
                  </button>
                </div>

                {/* Fine-grained group selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Departament Șofer
                    </label>
                    <select
                      value={allDriverDeptSame ? firstSt.driverDept : ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          updateGroupFields(group.items, { driverDept: e.target.value });
                        }
                      }}
                      aria-label={`Departament șofer pentru ${group.driverKey}`}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-700 focus:outline-none"
                    >
                      {!allDriverDeptSame && <option value="">— Mixt —</option>}
                      {selectableDepartments.map((d) => (
                        <option key={d} value={d}>
                          {d === EXCLUSION_DEPARTMENT ? 'EXCLUS (Exclus din calcul)' : d}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-[10px] font-medium">
                      {anyDriverChanged ? (
                        <span className="text-sky-700">
                          Se schimbă: {group.fromDept} → {firstSt.driverDept}
                        </span>
                      ) : (
                        <span className="text-slate-500">Rămâne {group.fromDept}</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Departament {group.plates.length > 1 ? 'Mașini' : `Mașină (${group.plates[0]})`}
                    </label>
                    <select
                      value={allTruckDeptSame ? firstSt.truckDept : '__mixed__'}
                      onChange={(e) => {
                        if (e.target.value !== '__mixed__') {
                          updateGroupFields(group.items, { truckDept: e.target.value });
                        }
                      }}
                      aria-label={`Departament mașină pentru ${group.driverKey}`}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-700 focus:outline-none"
                    >
                      {!allTruckDeptSame && (
                        <option value="__mixed__" disabled>
                          — Mixt ({group.toDepts.join(', ')}) —
                        </option>
                      )}
                      {selectableDepartments.map((d) => (
                        <option key={d} value={d}>
                          {d === EXCLUSION_DEPARTMENT ? 'EXCLUS (Exclus din calcul)' : d}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-[10px] font-medium">
                      {anyTruckChanged ? (
                        <span className="text-emerald-700">
                          Se schimbă: {group.toDepts.join(', ')} → {firstSt.truckDept}
                        </span>
                      ) : (
                        <span className="text-slate-500">Rămâne {group.toDepts.join(', ')}</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Mută amândoi pe:
                    </label>
                    <select
                      value={bothSharedValue}
                      onChange={(e) => {
                        const chosen = e.target.value;
                        if (!chosen) return;
                        updateGroupFields(group.items, {
                          driverDept: chosen,
                          truckDept: chosen,
                          tripCalcDept: !isNonOperationalDept(chosen) ? chosen : undefined,
                        });
                      }}
                      aria-label={`Mută amândoi pe departament pentru ${group.driverKey}`}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-700 focus:outline-none"
                    >
                      <option value="">— Separat —</option>
                      {selectableDepartments.map((d) => (
                        <option key={d} value={d}>
                          Amândoi → {d === EXCLUSION_DEPARTMENT ? 'EXCLUS' : d}
                        </option>
                      ))}
                    </select>
                    <div className="mt-1 text-[10px] text-slate-500">
                      Setează rapid același dept.
                    </div>
                  </div>
                </div>

                {anyDriverChanged && (
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-900">
                      <Calendar className="h-3.5 w-3.5 text-sky-700" />
                      <span>Data schimbării șoferului în istoric (consum normat):</span>
                    </label>
                    <input
                      type="date"
                      value={firstSt.effectiveDate}
                      onChange={(e) =>
                        updateGroupFields(group.items, { effectiveDate: e.target.value })
                      }
                      className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-mono-num font-semibold text-slate-900 focus:border-sky-700 focus:outline-none sm:w-40"
                    />
                  </div>
                )}

                {/* Collapsible Individual Trips Table for this driver */}
                {group.items.length > 1 && (
                  <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedDrivers((prev) => ({
                          ...prev,
                          [group.driverKey]: !prev[group.driverKey],
                        }))
                      }
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100/80 transition-colors"
                    >
                      <span className="flex items-center gap-1.5">
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                        )}
                        <span>
                          Detalii curse individuale ({group.items.length} ·{' '}
                          {group.totalKm.toLocaleString('ro-RO')} km)
                        </span>
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {isExpanded ? 'Ascunde' : 'Editează separat dacă diferă'}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-200 bg-white max-h-56 overflow-y-auto">
                        <table className="w-full text-[11px] border-collapse">
                          <thead className="bg-slate-100 text-slate-600 sticky top-0">
                            <tr>
                              <th className="px-2.5 py-1.5 text-left font-semibold">Camion</th>
                              <th className="px-2.5 py-1.5 text-left font-semibold">Data cursă</th>
                              <th className="px-2.5 py-1.5 text-right font-semibold">KM</th>
                              <th className="px-2.5 py-1.5 text-left font-semibold">
                                Consum cursă
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.items.map((p) => {
                              const st = itemStates[p.id] || defaultStateForPrompt(p);
                              return (
                                <tr
                                  key={p.id}
                                  className="border-t border-slate-100 hover:bg-slate-50/80"
                                >
                                  <td className="px-2.5 py-1.5 font-mono-num font-semibold text-slate-800">
                                    {p.newPlate}{' '}
                                    <span className="text-[10px] font-normal text-slate-500">
                                      ({p.toDept})
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-1.5 font-mono-num text-slate-600">
                                    {p.tripDateLabel || p.effectiveDate}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right font-mono-num text-slate-700">
                                    {p.tripKm != null && p.tripKm > 0
                                      ? p.tripKm.toLocaleString('ro-RO')
                                      : '—'}
                                  </td>
                                  <td className="px-2.5 py-1">
                                    <select
                                      value={st.tripCalcDept}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setItemStates((prev) => ({
                                          ...prev,
                                          [p.id]: { ...st, tripCalcDept: val },
                                        }));
                                      }}
                                      aria-label={`Consum cursă ${p.newPlate} ${p.tripDateLabel || ''}`}
                                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                                    >
                                      {operationalDepartments.map((d) => {
                                        const fl = fleet?.[plate(p.newPlate)] || fleet?.[p.newPlate];
                                        const resolvedNorm = fl
                                          ? lookupNormForDeptOnTruck(fl, d, normRules, fleet)
                                          : null;
                                        const hintVal =
                                          resolvedNorm ??
                                          (d === p.fromDept
                                            ? p.driverNormL100
                                            : d === p.toDept
                                              ? p.truckNormL100
                                              : null);
                                        const normHint =
                                          hintVal != null
                                            ? ` · ${fmtRo(hintVal, 1)} L/100`
                                            : '';
                                        return (
                                          <option key={d} value={d}>
                                            {d}
                                            {normHint}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5">
          <button
            type="button"
            onClick={() => onDismissAll(allIds)}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
          >
            Închide fără salvări
          </button>
          <button
            type="button"
            onClick={() => onConfirm(resolutions, allIds)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors"
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>
              {resolutions.length <= 1
                ? 'Salvează selecția'
                : `Salvează selecțiile (${resolutions.length} curse / ${driverGroups.length} șoferi)`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

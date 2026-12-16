import React from 'react';
import { AlertCircle, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import { PendingImportState } from '../types/fleet';

type SheetTargetKey = 'gits' | 'volvo' | 'camioane' | 'soferi';

interface PendingImportCardProps {
  pending: PendingImportState | null;
  counts: Record<SheetTargetKey, number>;
  onToggleTarget: (target: SheetTargetKey) => void;
  onToggleTruckDiff?: (plateKey: string) => void;
  onToggleDriverDiff?: (driverKey: string) => void;
  onToggleDriverDiffLiquidate?: (driverKey: string) => void;
  onToggleDriverDiffExclude?: (driverKey: string) => void;
  onToggleAbsentTruck?: (plateKey: string) => void;
  onToggleAbsentDriver?: (driverKey: string) => void;
  onToggleAbsentDriverExclude?: (driverKey: string) => void;
  onBatchDiffSelect?: (
    kind: 'camioane' | 'soferi',
    action: 'all' | 'none' | 'new_only'
  ) => void;
  onUpdateOverrideMonthKey?: (monthKey: string) => void;
  onConfirm: (mode: 'add' | 'rep') => void;
  onCancel: () => void;
}

const TARGET_INFO: { key: SheetTargetKey; label: string; hint: string }[] = [
  { key: 'gits', label: 'Foi Parcurs', hint: 'Foaia Foi Parcurs' },
  { key: 'volvo', label: 'Telematică', hint: 'Foaia Telematică' },
  { key: 'camioane', label: 'CAMIOANE', hint: 'Foaia CAMIOANE / MASINI' },
  { key: 'soferi', label: 'SOFERI', hint: 'Foaia SOFERI' },
];

export const PendingImportCard: React.FC<PendingImportCardProps> = ({
  pending,
  counts,
  onToggleTarget,
  onToggleTruckDiff,
  onToggleDriverDiff,
  onToggleDriverDiffLiquidate,
  onToggleDriverDiffExclude,
  onToggleAbsentTruck,
  onToggleAbsentDriver,
  onToggleAbsentDriverExclude,
  onBatchDiffSelect,
  onUpdateOverrideMonthKey,
  onConfirm,
  onCancel,
}) => {
  if (!pending) return null;

  const matchedEntries = TARGET_INFO.filter((t) => Boolean(pending.detected.matched[t.key]));
  const isMultiNoMatch = pending.target === 'multi' && matchedEntries.length === 0;
  const fallbackTarget = pending.target !== 'multi' ? pending.target : null;

  const titleLabel =
    matchedEntries.length > 1
      ? `Import multi-sheet (${matchedEntries.map((m) => m.label).join(' + ')})`
      : matchedEntries.length === 1
        ? `Import ${matchedEntries[0].label}`
        : fallbackTarget
          ? `Import ${TARGET_INFO.find((t) => t.key === fallbackTarget)?.label}`
          : 'Import fișier Excel';

  const showCamioaneDiff =
    pending.selectedTargets.includes('camioane') && pending.diffPreview?.camioane;
  const showSoferiDiff =
    pending.selectedTargets.includes('soferi') && pending.diffPreview?.soferi;

  const truckItems = pending.diffPreview?.camioane?.items ?? [];
  const truckUnchanged = pending.diffPreview?.camioane?.unchangedCount ?? 0;
  const driverItems = pending.diffPreview?.soferi?.items ?? [];
  const driverUnchanged = pending.diffPreview?.soferi?.unchangedCount ?? 0;

  const absentTrucks = showCamioaneDiff ? (pending.diffPreview?.absentTrucks ?? []) : [];
  const absentDrivers = showSoferiDiff ? (pending.diffPreview?.absentDrivers ?? []) : [];

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 shadow-xs">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-emerald-300 shrink-0">
          <FileSpreadsheet className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">{titleLabel}</h3>
            <p className="mt-0.5 text-xs text-slate-600 truncate">
              Fișier: <span className="font-semibold text-slate-900">{pending.file.name}</span>
              {pending.detected.allSheetNames.length > 0 && (
                <> · Foi în fișier: {pending.detected.allSheetNames.join(', ')}</>
              )}
            </p>
          </div>

          {isMultiNoMatch ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                Nu am găsit foi denumite <span className="font-semibold">Foi Parcurs</span>,{' '}
                <span className="font-semibold">Telematică</span>,{' '}
                <span className="font-semibold">CAMIOANE</span> /{' '}
                <span className="font-semibold">MASINI</span> sau{' '}
                <span className="font-semibold">SOFERI</span> în acest fișier. Redenumește foile exact la fel și reîncearcă.
              </div>
            </div>
          ) : matchedEntries.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {matchedEntries.map((item) => {
                const checked = pending.selectedTargets.includes(item.key);
                const actualSheet = pending.detected.matched[item.key];
                return (
                  <label
                    key={item.key}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      checked
                        ? 'border-slate-600 bg-white text-slate-900'
                        : 'border-slate-200 bg-white/60 text-slate-500'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleTarget(item.key)}
                        className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
                      />
                      <span className="font-semibold truncate">{item.label}</span>
                      <span className="text-[11px] text-slate-400 truncate">
                        ({actualSheet})
                      </span>
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                      {counts[item.key]} exist.
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-slate-600">
              Date existente:{' '}
              <span className="font-mono-num font-semibold text-slate-900">
                {fallbackTarget ? counts[fallbackTarget] : 0}
              </span>{' '}
              rânduri · Se va citi prima foaie ({pending.detected.allSheetNames[0] || 'CSV'}).
            </div>
          )}

          {pending.selectedTargets.includes('volvo') && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-2xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-slate-900">Luna atribuită pentru datele de Telematică:</div>
                <div className="text-[11px] text-slate-500">
                  Rapoartele de Telematică nu conțin date calendaristice. Alege luna pentru care încarci acest fișier:
                </div>
              </div>
              <select
                value={pending.overrideMonthKey ?? ''}
                onChange={(e) => onUpdateOverrideMonthKey?.(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-slate-500 focus:outline-none"
              >
                <option value="">Detectează automat (coloana Q / foi / nume fișier)</option>
                <option value="2026-01">Ianuarie 2026</option>
                <option value="2026-02">Februarie 2026</option>
                <option value="2026-03">Martie 2026</option>
                <option value="2026-04">Aprilie 2026</option>
                <option value="2026-05">Mai 2026</option>
                <option value="2026-06">Iunie 2026</option>
                <option value="2026-07">Iulie 2026</option>
                <option value="2026-08">August 2026</option>
                <option value="2026-09">Septembrie 2026</option>
                <option value="2026-10">Octombrie 2026</option>
                <option value="2026-11">Noiembrie 2026</option>
                <option value="2026-12">Decembrie 2026</option>
                <option value="2025-01">Ianuarie 2025</option>
                <option value="2025-02">Februarie 2025</option>
                <option value="2025-03">Martie 2025</option>
                <option value="2025-04">Aprilie 2025</option>
                <option value="2025-05">Mai 2025</option>
                <option value="2025-06">Iunie 2025</option>
                <option value="2025-07">Iulie 2025</option>
                <option value="2025-08">August 2025</option>
                <option value="2025-09">Septembrie 2025</option>
                <option value="2025-10">Octombrie 2025</option>
                <option value="2025-11">Noiembrie 2025</option>
                <option value="2025-12">Decembrie 2025</option>
              </select>
            </div>
          )}

          {/* Selective Diff Warning & Per-Item Checkboxes for CAMIOANE & SOFERI */}
          {(showCamioaneDiff || showSoferiDiff) && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/90 p-3 space-y-3 text-xs">
              <div className="flex items-start gap-2 text-amber-950">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Atenționare sincronizare CAMIOANE &amp; SOFERI (mod „Adaugă / Actualizează”)
                  </div>
                  <p className="text-[11px] text-amber-900/90 mt-0.5">
                    Înregistrările identice sunt ignorate automat. Bifează doar camioanele și șoferii noi sau modificați pe care vrei să îi salvezi.
                  </p>
                </div>
              </div>

              {showCamioaneDiff && (
                <div className="rounded-md border border-slate-200 bg-white p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      CAMIOANE: {truckItems.length} diferențe ({pending.selectedTruckDiffs.length} bifate) ·{' '}
                      <span className="font-normal text-slate-500">
                        {truckUnchanged} identice ignorate
                      </span>
                    </div>
                    {truckItems.length > 0 && onBatchDiffSelect && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onBatchDiffSelect('camioane', 'all')}
                          className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-medium text-slate-800 hover:bg-slate-100"
                        >
                          Bifează tot
                        </button>
                        <button
                          type="button"
                          onClick={() => onBatchDiffSelect('camioane', 'new_only')}
                          className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-medium text-slate-800 hover:bg-slate-100"
                        >
                          Doar cele noi
                        </button>
                        <button
                          type="button"
                          onClick={() => onBatchDiffSelect('camioane', 'none')}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Debifează tot
                        </button>
                      </div>
                    )}
                  </div>

                  {truckItems.length === 0 ? (
                    <div className="text-[11px] text-slate-500">
                      Toate camioanele din fișier există deja cu aceleași date — nu sunt modificări de salvat.
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded">
                      {truckItems.map((item) => {
                        const checked = pending.selectedTruckDiffs.includes(item.key);
                        return (
                          <label
                            key={item.key}
                            className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-50"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => onToggleTruckDiff?.(item.key)}
                                className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
                              />
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                                  item.kind === 'new'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {item.kind === 'new' ? 'Nou' : 'Modificat'}
                              </span>
                              <span className="font-mono-num font-semibold text-slate-900 shrink-0">
                                {item.key}
                              </span>
                            </span>
                            <span className="font-mono-num text-[11px] text-slate-600 truncate text-right">
                              {item.existing
                                ? `${item.existing.y ?? '—'} / ${item.existing.n ?? '—'} / ${item.existing.d || '—'} → `
                                : ''}
                              <span className="font-semibold text-slate-900">
                                {item.incoming.y ?? '—'} / {item.incoming.n ?? '—'} / {item.incoming.d || '—'}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {showSoferiDiff && (
                <div className="rounded-md border border-slate-200 bg-white p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900">
                      SOFERI: {driverItems.length} diferențe ({pending.selectedDriverDiffs.length} bifate) ·{' '}
                      <span className="font-normal text-slate-500">
                        {driverUnchanged} identici ignorați
                      </span>
                    </div>
                    {driverItems.length > 0 && onBatchDiffSelect && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onBatchDiffSelect('soferi', 'all')}
                          className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-medium text-slate-800 hover:bg-slate-100"
                        >
                          Bifează tot
                        </button>
                        <button
                          type="button"
                          onClick={() => onBatchDiffSelect('soferi', 'new_only')}
                          className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 font-medium text-slate-800 hover:bg-slate-100"
                        >
                          Doar cei noi
                        </button>
                        <button
                          type="button"
                          onClick={() => onBatchDiffSelect('soferi', 'none')}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-600 hover:bg-slate-50"
                        >
                          Debifează tot
                        </button>
                      </div>
                    )}
                  </div>

                  {driverItems.length === 0 ? (
                    <div className="text-[11px] text-slate-500">
                      Toți șoferii din fișier există deja cu același departament — nu sunt modificări de salvat.
                    </div>
                  ) : (
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded">
                      {driverItems.map((item) => {
                        const checked = pending.selectedDriverDiffs.includes(item.key);
                        const isLiq = pending.selectedDriverDiffsToLiquidate.includes(item.key);
                        const isExcl = pending.selectedDriverDiffsToExclude.includes(item.key);
                        return (
                          <div
                            key={item.key}
                            className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-50"
                          >
                            <label className="flex cursor-pointer items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => onToggleDriverDiff?.(item.key)}
                                className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-700"
                              />
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                                  item.kind === 'new'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {item.kind === 'new' ? 'Nou' : 'Modificat'}
                              </span>
                              <span className="font-medium text-slate-900 truncate">
                                {item.key}
                              </span>
                              <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                                {item.existingDept ? `${item.existingDept} → ` : ''}
                                <span className="font-semibold text-slate-800">
                                  {item.incomingDept}
                                </span>
                              </span>
                            </label>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                                <input
                                  type="checkbox"
                                  checked={isLiq}
                                  onChange={() => onToggleDriverDiffLiquidate?.(item.key)}
                                  className="h-3 w-3 rounded border-slate-300 accent-amber-600"
                                />
                                <span className={isLiq ? 'font-semibold text-amber-800' : ''}>
                                  Lichidat
                                </span>
                              </label>
                              <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                                <input
                                  type="checkbox"
                                  checked={isExcl}
                                  onChange={() => onToggleDriverDiffExclude?.(item.key)}
                                  className="h-3 w-3 rounded border-slate-300 accent-red-700"
                                />
                                <span className={isExcl ? 'font-semibold text-red-700' : ''}>
                                  Exclus din calcul
                                </span>
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {(absentTrucks.length > 0 || absentDrivers.length > 0) && (
                <div className="rounded-md border border-red-300 bg-red-50/90 p-3 space-y-3">
                  <div className="flex items-start gap-2 text-red-950">
                    <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">
                        Camioane sau șoferi fără activitate / absenți în noul import
                      </div>
                      <p className="text-[11px] text-red-900/90 mt-0.5">
                        Următorii șoferi sau camioane există în sistem dar nu apar în datele importate. Bifează-le dacă s-au vândut, s-au lichidat sau trebuie excluse din calcul:
                      </p>
                    </div>
                  </div>

                  {absentTrucks.length > 0 && (
                    <div className="rounded-md border border-slate-200 bg-white p-2.5 space-y-2">
                      <div className="font-semibold text-slate-900">
                        Camioane absente în import ({absentTrucks.length}):
                      </div>
                      <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded">
                        {absentTrucks.map((pl) => {
                          const checked = pending.selectedAbsentTrucksToSell.includes(pl);
                          return (
                            <label
                              key={pl}
                              className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-50"
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => onToggleAbsentTruck?.(pl)}
                                  className="h-3.5 w-3.5 rounded border-slate-300 accent-red-700"
                                />
                                <span className="font-mono-num font-semibold text-slate-900">{pl}</span>
                              </span>
                              <span className="text-[11px] font-medium text-red-700">
                                Marchează ca vândută (ascunde N/A)
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {absentDrivers.length > 0 && (
                    <div className="rounded-md border border-slate-200 bg-white p-2.5 space-y-2">
                      <div className="font-semibold text-slate-900">
                        Șoferi absenți în import ({absentDrivers.length}):
                      </div>
                      <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded">
                        {absentDrivers.map((dr) => {
                          const liqChecked = pending.selectedAbsentDriversToLiquidate.includes(dr);
                          const exclChecked = pending.selectedAbsentDriversToExclude.includes(dr);
                          return (
                            <div
                              key={dr}
                              className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-slate-50"
                            >
                              <span className="font-medium text-slate-900">{dr}</span>
                              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                                  <input
                                    type="checkbox"
                                    checked={liqChecked}
                                    onChange={() => onToggleAbsentDriver?.(dr)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 accent-amber-600"
                                  />
                                  <span className={liqChecked ? 'font-semibold text-amber-800' : ''}>
                                    Lichidat
                                  </span>
                                </label>
                                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100">
                                  <input
                                    type="checkbox"
                                    checked={exclChecked}
                                    onChange={() => onToggleAbsentDriverExclude?.(dr)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 accent-red-700"
                                  />
                                  <span className={exclChecked ? 'font-semibold text-red-700' : ''}>
                                    Exclus din calcul
                                  </span>
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!isMultiNoMatch && (
              <>
                <button
                  type="button"
                  disabled={pending.selectedTargets.length === 0}
                  onClick={() => onConfirm('add')}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-40 transition-colors"
                >
                  Salvează selecția (Adaugă / Actualizează)
                </button>
                <button
                  type="button"
                  disabled={pending.selectedTargets.length === 0}
                  onClick={() => onConfirm('rep')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 transition-colors"
                >
                  Înlocuiește tot
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Anulează
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

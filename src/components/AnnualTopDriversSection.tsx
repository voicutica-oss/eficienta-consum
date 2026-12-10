import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, ChevronDown, ChevronUp, FileText } from 'lucide-react';
import {
  AnalysisSettings,
  AnnualTopDriverItem,
  AppStorageState,
  QuickSaveDriverInput,
  UnregisteredDriverSuggestion,
} from '../types/fleet';
import {
  computeAnnualTop3Drivers,
  expandComunitateTripsByMonth,
  fmtRo,
  getAvailableGitsYears,
  getEffectiveTripMonthKey,
  normalizeDeptName,
} from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { UnregisteredDriversSuggestionCard } from './UnregisteredDriversSuggestionCard';
import { useChartMinKm } from '../hooks/useChartMinKm';
import { ChartMinKmControl } from './ChartMinKmControl';

interface AnnualTopDriversSectionProps {
  state: AppStorageState;
  settings: AnalysisSettings;
  departments: string[];
  externalDeptFilter?: string;
  periodLabel?: string;
  unregisteredDrivers?: UnregisteredDriverSuggestion[];
  onQuickSaveDriver?: (item: QuickSaveDriverInput) => void;
  onQuickSaveAllDrivers?: (items: QuickSaveDriverInput[]) => void;
}

type MedalType = 'AUR' | 'ARGINT' | 'BRONZ';

const MEDAL_CONFIG: Record<
  MedalType,
  {
    label: string;
    rimStroke: string;
    faceFill: string;
    innerStroke: string;
    ribbonLeft: string;
    ribbonRight: string;
    numFill: string;
    accentText: string;
    surfaceBg: string;
    barColor: string;
  }
> = {
  AUR: {
    label: 'Medalie de Aur',
    rimStroke: '#b45309',
    faceFill: '#fef3c7',
    innerStroke: '#f59e0b',
    ribbonLeft: '#d97706',
    ribbonRight: '#92400e',
    numFill: '#78350f',
    accentText: 'text-amber-800',
    surfaceBg: 'bg-amber-50/35',
    barColor: 'bg-amber-500',
  },
  ARGINT: {
    label: 'Medalie de Argint',
    rimStroke: '#475569',
    faceFill: '#f1f5f9',
    innerStroke: '#94a3b8',
    ribbonLeft: '#64748b',
    ribbonRight: '#334155',
    numFill: '#1e293b',
    accentText: 'text-slate-700',
    surfaceBg: 'bg-slate-50/55',
    barColor: 'bg-slate-500',
  },
  BRONZ: {
    label: 'Medalie de Bronz',
    rimStroke: '#9a3412',
    faceFill: '#ffedd5',
    innerStroke: '#ea580c',
    ribbonLeft: '#c2410c',
    ribbonRight: '#7c2d12',
    numFill: '#7c2d12',
    accentText: 'text-orange-800',
    surfaceBg: 'bg-orange-50/25',
    barColor: 'bg-orange-600',
  },
};

const MedalBadgeSvg: React.FC<{
  rank: number;
  medal: MedalType;
}> = ({ rank, medal }) => {
  const cfg = MEDAL_CONFIG[medal];
  return (
    <svg
      width="42"
      height="48"
      viewBox="0 0 42 48"
      fill="none"
      aria-label={`Locul ${rank} - ${cfg.label}`}
      className="shrink-0"
    >
      <path d="M12 2H19.5L21 14H14.5L12 2Z" fill={cfg.ribbonLeft} />
      <path d="M30 2H22.5L21 14H27.5L30 2Z" fill={cfg.ribbonRight} />
      <circle
        cx="21"
        cy="28"
        r="15.5"
        fill={cfg.faceFill}
        stroke={cfg.rimStroke}
        strokeWidth="2"
      />
      <circle
        cx="21"
        cy="28"
        r="11.5"
        fill="none"
        stroke={cfg.innerStroke}
        strokeWidth="1.25"
        strokeDasharray="2 2"
      />
      <text
        x="21"
        y="33"
        textAnchor="middle"
        fill={cfg.numFill}
        fontSize="14"
        fontWeight="800"
        fontFamily="JetBrains Mono, ui-monospace, monospace"
      >
        {rank}
      </text>
    </svg>
  );
};

export const AnnualTopDriversSection: React.FC<AnnualTopDriversSectionProps> = ({
  state,
  settings,
  departments,
  externalDeptFilter,
  periodLabel,
  unregisteredDrivers = [],
  onQuickSaveDriver,
  onQuickSaveAllDrivers,
}) => {
  const availableYears = useMemo(
    () =>
      getAvailableGitsYears(state.gits, undefined, {
        state,
        comunitateMinDays: settings.comunitateMinDays,
      }),
    [state, settings.comunitateMinDays]
  );
  const non2025Years = useMemo(
    () => availableYears.filter((y) => y !== 2025),
    [availableYears]
  );
  const currentCalendarYear = new Date().getFullYear();

  const preferredYear = useMemo(() => {
    if (non2025Years.includes(currentCalendarYear)) return currentCalendarYear;
    if (non2025Years.length > 0) return non2025Years[0];
    return availableYears[0] || currentCalendarYear;
  }, [non2025Years, availableYears, currentCalendarYear]);

  const [selectedYear, setSelectedYear] = useState<number>(preferredYear);
  const [deptFilter, setDeptFilter] = useState<string>(externalDeptFilter || 'EXTERN');
  const [truckDeptFilter, setTruckDeptFilter] = useState<string>('ALL');
  const [showCriteria, setShowCriteria] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (externalDeptFilter) {
      setDeptFilter(externalDeptFilter);
    }
  }, [externalDeptFilter]);

  useEffect(() => {
    if (availableYears.length === 0) return;
    if (!availableYears.includes(selectedYear)) {
      setSelectedYear(preferredYear);
    }
  }, [availableYears, selectedYear, preferredYear]);

  const yearMonthsCount = useMemo(() => {
    const prefix = `${selectedYear}-`;
    const set = new Set<string>();
    const expanded = expandComunitateTripsByMonth(
      state.gits,
      state,
      settings.comunitateMinDays
    );
    for (const g of expanded) {
      const mk = getEffectiveTripMonthKey(g);
      if (mk && mk.startsWith(prefix)) set.add(mk);
    }
    return Math.max(1, set.size);
  }, [state, selectedYear, settings.comunitateMinDays]);

  const isInternDept = normalizeDeptName(deptFilter) === 'INTERN';
  const minKmCtrl = useChartMinKm(yearMonthsCount, isInternDept ? 500 : 10000);

  const result = useMemo(
    () =>
      computeAnnualTop3Drivers(state, selectedYear, {
        deptFilter,
        truckDeptFilter,
        tonnageCoeff: settings.tonnageCoeff,
        minKmScor: settings.minKmScor,
        comunitateMinDays: settings.comunitateMinDays,
        overLimitThreshold: settings.overLimitThreshold,
        minKmOverride: minKmCtrl.value,
      }),
    [state, selectedYear, deptFilter, truckDeptFilter, settings, minKmCtrl.value]
  );

  if (availableYears.length === 0) {
    return null;
  }

  const handleExportPdf = async () => {
    if (!sectionRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportSingleElementToPdf({
        element: sectionRef.current,
        title: periodLabel
          ? `Top 3 Medalii + Locurile 4–5 (${periodLabel})`
          : `Top 3 Medalii + Locurile 4–5 (${result.year})`,
        subtitle: `Departament: ${deptFilter === 'ALL' ? 'Toți (fără INTERN)' : deptFilter} · ${result.eligibleCount} eligibili (>= ${result.minKmThreshold.toLocaleString('ro-RO')} km, >= ${result.minMonthsThreshold} luni)`,
        filename: `Top_Soferi_${periodLabel ? periodLabel.replace(/\s+/g, '_') : result.year}_${deptFilter}.pdf`,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <section
      ref={sectionRef}
      data-pdf-block="true"
      className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
    >
      {/* Header */}
      <div className="border-b border-slate-100 px-4 py-3.5 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-700 shrink-0">
            <Award className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-slate-900">
              {periodLabel
                ? `Top 3 Medalii & Locurile 4–5 (${periodLabel})`
                : `Top 3 Medalii & Locurile 4–5 (${result.year})`}
            </h3>
            <p className="text-[11px] text-slate-500 font-mono-num">
              Doar șoferii salvați în ȘOFERI{deptFilter === 'ALL' ? ' (fără INTERN)' : ''} · {result.eligibleCount} eligibili din{' '}
              {result.totalActiveDriversInYear} șoferi activi (≥{' '}
              {result.minKmThreshold.toLocaleString('ro-RO')} km · ≥{' '}
              {result.minMonthsThreshold}{' '}
              {result.minMonthsThreshold === 1 ? 'lună' : 'luni'})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            data-pdf-hide="true"
            className="inline-flex flex-wrap items-center rounded-xl border border-slate-200/90 bg-slate-100/80 p-0.5 text-[11px]"
            role="group"
            aria-label="Filtru departament Top 3 anual"
          >
            {['ALL', ...departments].map((d) => {
              const active = deptFilter === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDeptFilter(d)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {d === 'ALL' ? 'Toate' : d}
                </button>
              );
            })}
          </div>

          <select
            data-pdf-hide="true"
            value={truckDeptFilter}
            onChange={(e) => setTruckDeptFilter(e.target.value)}
            aria-label="Filtru departament camion Top 3"
            title="Filtrează consumurile doar pe camioanele din departamentul selectat"
            className="rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-800 transition-colors focus:border-emerald-600 focus:outline-none"
          >
            <option value="ALL">Camion: Toate</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                Camion: {d}
              </option>
            ))}
          </select>

          <div data-pdf-hide="true">
            <ChartMinKmControl
              value={minKmCtrl.value}
              autoValue={minKmCtrl.autoValue}
              monthCount={minKmCtrl.monthCount}
              isCustom={minKmCtrl.isCustom}
              onChange={minKmCtrl.setValue}
              onReset={minKmCtrl.reset}
            />
          </div>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            aria-label="Selectează anul pentru Top 3 Șoferi"
            className="rounded-xl border border-slate-200/90 bg-slate-50/70 px-3 py-1.5 text-xs font-mono-num font-semibold text-slate-900 transition-colors focus:border-emerald-600 focus:bg-white focus:outline-none"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                Anul {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-pdf-hide="true"
            onClick={() => setShowCriteria((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <span>Criterii</span>
            {showCriteria ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            data-pdf-hide="true"
            onClick={() => void handleExportPdf()}
            disabled={result.top3.length === 0 || exportingPdf}
            title="Exportă Top 3 Șoferi Anual ca PDF"
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingPdf ? '...' : 'PDF'}</span>
          </button>
        </div>
      </div>

      {onQuickSaveDriver && onQuickSaveAllDrivers && unregisteredDrivers.length > 0 && (
        <div className="border-b border-slate-100 p-3.5">
          <UnregisteredDriversSuggestionCard
            drivers={unregisteredDrivers}
            departments={departments}
            registeredDeptMap={state.dept}
            contextLabel="top"
            onSaveDriver={onQuickSaveDriver}
            onSaveAllDrivers={onQuickSaveAllDrivers}
          />
        </div>
      )}

      {/* Collapsible Rigorous Methodology Note */}
      {showCriteria && (
        <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 text-[11px] text-slate-600 space-y-1">
          <div className="font-semibold text-slate-800">
            Metodologie Indice Riguros Anual (0–100 puncte):
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono-num">
            {result.hasVolvoTelemetry ? (
              <>
                <span>40% Eficiență vs. Normat (GITS + Volvo Gol)</span>
                <span>20% Volum KM &amp; Litri economisiți (cu ajustare tonaj)</span>
                <span>15% Constanță lunară (luni în normă &amp; stabilitate)</span>
                <span>15% Telemetrie Volvo (Scor, Eco, Croazieră, Ralanti)</span>
                <span>10% Tendință evoluție anuală</span>
              </>
            ) : (
              <>
                <span>46% Eficiență vs. Normat GITS</span>
                <span>24% Volum KM &amp; Litri economisiți (cu ajustare tonaj)</span>
                <span>18% Constanță lunară (luni în normă &amp; stabilitate)</span>
                <span>12% Tendință evoluție anuală</span>
              </>
            )}
          </div>
          <div className="text-slate-500">
            Referința (Normat, Gol GITS, Economie reală și Telemetrie Volvo) este calculată ponderat pe kilometri pe toate mașinile pe care a circulat șoferul în anul selectat. Șoferii lichidați și șoferii/camioanele bifate „Exclus din calcul” sunt excluși automat.
          </div>
        </div>
      )}

      {result.top3.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          Nu există șoferi salvați în ȘOFERI cu activitate GITS/Volvo în anul{' '}
          <span className="font-semibold text-slate-700">{result.year}</span>
          {deptFilter !== 'ALL' ? ` pentru departamentul ${deptFilter}` : ''}.
        </div>
      ) : (
        <div>
          <div className="grid grid-cols-1 divide-y md:grid-cols-3 md:divide-y-0 md:divide-x divide-slate-100">
            {result.top3.map((driver) => {
              const medalKey: MedalType = driver.medal || 'BRONZ';
              const cfg = MEDAL_CONFIG[medalKey];
              const pillars = [
                { label: 'Normat', val: driver.breakdown.normScore },
                { label: 'KM & Economie', val: driver.breakdown.volumeScore },
                { label: 'Constanță', val: driver.breakdown.consistencyScore },
                ...(driver.breakdown.telemetryScore != null
                  ? [{ label: 'Volvo', val: driver.breakdown.telemetryScore }]
                  : []),
                { label: 'Tendință', val: driver.breakdown.trendScore },
              ];

              return (
                <article
                  key={driver.driverKey}
                  className={`p-4 flex flex-col justify-between gap-3.5 ${cfg.surfaceBg}`}
                >
                  {/* Top Medal + Score Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <MedalBadgeSvg rank={driver.rank} medal={medalKey} />
                      <div className="min-w-0">
                        <div className={`text-[11px] font-bold uppercase tracking-wide ${cfg.accentText}`}>
                          Locul {driver.rank} · {cfg.label}
                        </div>
                      <h4 className="font-display text-sm sm:text-base font-bold text-slate-900 break-words leading-snug">
                        {driver.displayName}
                      </h4>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        {driver.dept} ·{' '}
                        {driver.trucks.length > 1
                          ? `${driver.trucks.length} mașini conduse`
                          : `${driver.primaryTruck}${driver.primaryTruckYear ? ` (${driver.primaryTruckYear})` : ''}`}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[10px] font-medium text-slate-500">
                      Indice
                    </div>
                    <div className="font-mono-num text-xl font-extrabold text-slate-900 leading-none">
                      {fmtRo(driver.rigorousIndex, 1)}
                    </div>
                    <div className="font-mono-num text-[10px] text-slate-400">
                      / 100 p
                    </div>
                  </div>
                </div>

                {/* Rigorous Annual Metrics Table (unboxed hairline rows) */}
                <div className="divide-y divide-slate-200/70 border-y border-slate-200/70 text-xs">
                  <div className="flex items-center justify-between gap-2 py-1.5">
                    <span className="text-slate-600">
                      Gol vs. Normat{driver.trucks.length > 1 ? ' (mediat)' : ''}:
                    </span>
                    <span className="font-mono-num font-semibold text-slate-900 text-right">
                      {fmtRo(driver.avgGolGits, 2)} / {driver.avgNormat != null ? fmtRo(driver.avgNormat, 2) : '—'}{' '}
                      <span
                        className={
                          driver.diffFromNorm == null
                            ? 'text-slate-500 font-medium'
                            : driver.diffFromNorm <= 0
                              ? 'text-emerald-700 font-bold'
                              : 'text-red-700 font-bold'
                        }
                      >
                        (
                        {driver.diffFromNorm != null
                          ? `${driver.diffFromNorm > 0 ? '+' : ''}${fmtRo(driver.diffFromNorm, 2)}`
                          : 'fără normat'}
                        )
                      </span>
                    </span>
                  </div>

                  {driver.trucks.length > 0 && (
                    <div className="py-1.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span>Mașini conduse ({driver.trucks.length}):</span>
                        <span className="text-[10px] text-slate-400 font-mono-num">
                          km · Gol / Normat
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        {driver.trucks.map((tr) => (
                          <div
                            key={tr.plate}
                            className="flex items-center justify-between gap-2 text-[11px] font-mono-num text-slate-700"
                          >
                            <span className="font-semibold text-slate-800 truncate">
                              {tr.plate}
                              {tr.year ? (
                                <span className="font-normal text-slate-500"> ({tr.year})</span>
                              ) : null}
                            </span>
                            <span className="shrink-0 text-right">
                              {tr.km.toLocaleString('ro-RO')} km ·{' '}
                              <span className="font-semibold text-slate-900">
                                {tr.avgGolGits != null ? fmtRo(tr.avgGolGits, 1) : '—'}
                              </span>
                              <span className="text-slate-400"> / </span>
                              <span className="text-slate-600">
                                {tr.normat != null ? fmtRo(tr.normat, 1) : '—'}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-slate-600">
                      {periodLabel ? 'Economie reală perioadă:' : 'Economie reală an:'}
                    </span>
                    <span
                      className={`font-mono-num font-bold ${
                        driver.litersSaved == null
                          ? 'text-slate-400'
                          : driver.litersSaved >= 0
                            ? 'text-emerald-700'
                            : 'text-red-700'
                      }`}
                    >
                      {driver.litersSaved != null
                        ? `${driver.litersSaved > 0 ? '+' : ''}${driver.litersSaved.toLocaleString('ro-RO')} L`
                        : '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-slate-600">Distanță &amp; Activitate:</span>
                    <span className="font-mono-num font-semibold text-slate-900">
                      {driver.totalKm.toLocaleString('ro-RO')} km · {driver.activeMonths}/
                      {driver.totalYearMonths} luni
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-slate-600">Constanță &amp; Tonaj:</span>
                    <span className="font-mono-num font-slate-800">
                      {driver.evalMonthsCount > 0
                        ? `${driver.monthsWithinNorm}/${driver.evalMonthsCount} luni OK`
                        : `${driver.activeMonths} luni activ`}
                      {driver.avgTon != null ? ` · ${fmtRo(driver.avgTon, 1)} t` : ''}
                    </span>
                  </div>

                  {driver.volvoScore != null && (
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-slate-600">Telemetrie Volvo:</span>
                      <span className="font-mono-num font-semibold text-slate-800">
                        Scor {fmtRo(driver.volvoScore, 1)}
                        {driver.ecoPct != null ? ` · Eco ${fmtRo(driver.ecoPct, 0)}%` : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* 5-Pillar Compact Progress Breakdown */}
                <div className="space-y-1.5">
                  {pillars.map((p) => (
                    <div key={p.label} className="grid grid-cols-12 items-center gap-2 text-[10px]">
                      <span className="col-span-4 text-slate-600 truncate">
                        {p.label}
                      </span>
                      <div className="col-span-6 h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${cfg.barColor}`}
                          style={{ width: `${Math.max(4, Math.min(100, p.val))}%` }}
                        />
                      </div>
                      <span className="col-span-2 text-right font-mono-num font-semibold text-slate-700">
                        {fmtRo(p.val, 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
          </div>

          {result.runnersUp.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50/45">
              <div className="border-b border-slate-200/80 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Următorii clasați (Locul 4 &amp; Locul 5)
              </div>
              <div className="grid grid-cols-1 divide-y md:grid-cols-2 md:divide-y-0 md:divide-x divide-slate-200/80">
                {result.runnersUp.map((driver: AnnualTopDriverItem) => (
                  <article
                    key={driver.driverKey}
                    className="p-3.5 sm:px-4 flex flex-col gap-2.5 bg-white/70"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-300 bg-slate-100 font-mono-num text-xs font-extrabold text-slate-800 shrink-0">
                          #{driver.rank}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                            Locul {driver.rank}
                          </div>
                          <h4 className="font-display text-sm font-bold text-slate-900 break-words leading-snug">
                            {driver.displayName}
                          </h4>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {driver.dept} ·{' '}
                            {driver.trucks.length > 1
                              ? `${driver.trucks.length} mașini`
                              : `${driver.primaryTruck}${driver.primaryTruckYear ? ` (${driver.primaryTruckYear})` : ''}`}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="font-mono-num text-base font-extrabold text-slate-900 leading-none">
                          {fmtRo(driver.rigorousIndex, 1)}
                        </div>
                        <div className="font-mono-num text-[10px] text-slate-400">
                          / 100 p
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] font-mono-num border-t border-slate-100 pt-2">
                      <span className="text-slate-600">
                        Gol / Normat:{' '}
                        <strong className="text-slate-900">
                          {fmtRo(driver.avgGolGits, 2)} /{' '}
                          {driver.avgNormat != null ? fmtRo(driver.avgNormat, 2) : '—'}
                        </strong>{' '}
                        <span
                          className={
                            driver.diffFromNorm == null
                              ? 'text-slate-500'
                              : driver.diffFromNorm <= 0
                                ? 'text-emerald-700 font-bold'
                                : 'text-red-700 font-bold'
                          }
                        >
                          (
                          {driver.diffFromNorm != null
                            ? `${driver.diffFromNorm > 0 ? '+' : ''}${fmtRo(driver.diffFromNorm, 2)}`
                            : 'fără normat'}
                          )
                        </span>
                      </span>

                      <span
                        className={`font-bold ${
                          driver.litersSaved == null
                            ? 'text-slate-400'
                            : driver.litersSaved >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }`}
                      >
                        Economie:{' '}
                        {driver.litersSaved != null
                          ? `${driver.litersSaved > 0 ? '+' : ''}${driver.litersSaved.toLocaleString('ro-RO')} L`
                          : '—'}
                      </span>

                      <span className="text-slate-600">
                        {driver.totalKm.toLocaleString('ro-RO')} km · {driver.activeMonths}/
                        {driver.totalYearMonths} luni
                        {driver.volvoScore != null
                          ? ` · Volvo ${fmtRo(driver.volvoScore, 1)}`
                          : ''}
                      </span>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${Math.max(4, Math.min(100, driver.rigorousIndex))}%` }}
                      />
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

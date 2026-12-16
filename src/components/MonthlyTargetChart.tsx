import React, { useMemo, useRef, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileText, RotateCcw, Target } from 'lucide-react';
import { MonthlyTrendPoint } from '../types/fleet';
import { fmtRo } from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { useChartMinKm } from '../hooks/useChartMinKm';
import { ChartMinKmControl } from './ChartMinKmControl';

const TARGET_STORAGE_KEY = 'consumflota_target_l100_v1';

interface StoredTargetPref {
  mode: 'auto' | 'custom';
  value: number;
}

function loadTargetPref(): StoredTargetPref {
  try {
    const raw = localStorage.getItem(TARGET_STORAGE_KEY);
    if (!raw) return { mode: 'auto', value: 21.5 };
    const parsed = JSON.parse(raw) as Partial<StoredTargetPref>;
    return {
      mode: parsed.mode === 'custom' ? 'custom' : 'auto',
      value:
        typeof parsed.value === 'number' && !Number.isNaN(parsed.value) && parsed.value > 0
          ? parsed.value
          : 21.5,
    };
  } catch {
    return { mode: 'auto', value: 21.5 };
  }
}

interface MonthlyTargetChartProps {
  data: MonthlyTrendPoint[];
  defaultTargetGol: number | null;
  selectedMonths?: string[];
  activeMonthCount?: number;
  onSelectMonth?: (monthKey: string) => void;
}

interface ChartPoint {
  monthKey: string;
  shortLabel: string;
  label: string;
  avgGol: number | null;
  avgPlin: number | null;
  volvoAvgGol: number | null;
  volvoAvgPlin: number | null;
  targetLine: number;
  tripsCount: number;
  totalKm: number;
  volvoKm: number;
}

interface TooltipPayloadItem {
  payload?: ChartPoint;
}

const CustomTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const diffGits = pt.avgGol != null ? pt.avgGol - pt.targetLine : null;
  const diffVolvo = pt.volvoAvgGol != null ? pt.volvoAvgGol - pt.targetLine : null;
  const volvoVsGits =
    pt.volvoAvgGol != null && pt.avgGol != null ? pt.volvoAvgGol - pt.avgGol : null;

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white/95 backdrop-blur-md p-3.5 shadow-xl text-xs space-y-1.5 min-w-[235px]">
      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
        {pt.label}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">Gol Foi Parcurs:</span>
        <span className="font-mono-num font-bold text-sky-700">
          {pt.avgGol != null ? `${fmtRo(pt.avgGol, 2)} L/100` : '—'}
        </span>
      </div>
      {pt.volvoAvgGol != null && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-600">Gol Telematică:</span>
          <span className="font-mono-num font-bold text-orange-600">
            {fmtRo(pt.volvoAvgGol, 2)} L/100
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">Plin Foi Parcurs:</span>
        <span className="font-mono-num font-semibold text-slate-800">
          {pt.avgPlin != null ? `${fmtRo(pt.avgPlin, 2)} L/100` : '—'}
        </span>
      </div>
      {pt.volvoAvgPlin != null && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-600">Plin Telematică:</span>
          <span className="font-mono-num font-semibold text-amber-800">
            {fmtRo(pt.volvoAvgPlin, 2)} L/100
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-slate-600">Obiectiv stabilit:</span>
        <span className="font-mono-num font-semibold text-emerald-700">
          {fmtRo(pt.targetLine, 2)} L/100
        </span>
      </div>
      {(diffGits != null || diffVolvo != null) && (
        <div className="border-t border-slate-100 pt-1 space-y-1">
          {diffGits != null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Foi Parcurs vs. obiectiv:</span>
              <span
                className={`font-mono-num font-bold ${
                  diffGits <= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {diffGits > 0 ? `+${fmtRo(diffGits, 2)}` : fmtRo(diffGits, 2)} L/100
              </span>
            </div>
          )}
          {diffVolvo != null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-600">Telematică vs. obiectiv:</span>
              <span
                className={`font-mono-num font-bold ${
                  diffVolvo <= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {diffVolvo > 0 ? `+${fmtRo(diffVolvo, 2)}` : fmtRo(diffVolvo, 2)} L/100
              </span>
            </div>
          )}
          {volvoVsGits != null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-500">Diferență Telematică − Foi Parcurs:</span>
              <span className="font-mono-num font-semibold text-slate-700">
                {volvoVsGits > 0 ? `+${fmtRo(volvoVsGits, 2)}` : fmtRo(volvoVsGits, 2)} L/100
              </span>
            </div>
          )}
        </div>
      )}
      <div className="text-[10px] text-slate-400 font-mono-num pt-0.5 space-y-0.5">
        <div>
          Foi Parcurs: {pt.tripsCount} curse · {Math.round(pt.totalKm).toLocaleString('ro-RO')} km
        </div>
        {pt.volvoKm > 0 && (
          <div>Telematică: {Math.round(pt.volvoKm).toLocaleString('ro-RO')} km</div>
        )}
      </div>
    </div>
  );
};

export const MonthlyTargetChart: React.FC<MonthlyTargetChartProps> = ({
  data,
  defaultTargetGol,
  selectedMonths = [],
  activeMonthCount,
  onSelectMonth,
}) => {
  const [pref, setPref] = useState<StoredTargetPref>(() => loadTargetPref());
  const [exportingPdf, setExportingPdf] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  const effectiveMonthsCount = activeMonthCount ?? Math.max(1, data.length);
  const minKmCtrl = useChartMinKm(effectiveMonthsCount);
  const perMonthMinKm = Math.round(minKmCtrl.value / Math.max(1, minKmCtrl.monthCount));

  const activeTarget = useMemo(() => {
    if (pref.mode === 'custom') return pref.value;
    if (defaultTargetGol != null && defaultTargetGol > 0) {
      return Math.round(defaultTargetGol * 100) / 100;
    }
    return pref.value;
  }, [pref, defaultTargetGol]);

  const updatePref = (next: StoredTargetPref) => {
    setPref(next);
    try {
      localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const chartData = useMemo<ChartPoint[]>(
    () =>
      data
        .filter((m) => Math.max(m.totalKm, m.volvoKm ?? 0) >= perMonthMinKm)
        .map((m) => ({
          monthKey: m.monthKey,
          shortLabel: m.shortLabel,
          label: m.label,
          avgGol: m.avgGol != null ? Math.round(m.avgGol * 100) / 100 : null,
          avgPlin: m.avgPlin != null ? Math.round(m.avgPlin * 100) / 100 : null,
          volvoAvgGol:
            m.volvoAvgGol != null ? Math.round(m.volvoAvgGol * 100) / 100 : null,
          volvoAvgPlin:
            m.volvoAvgPlin != null ? Math.round(m.volvoAvgPlin * 100) / 100 : null,
          targetLine: activeTarget,
          tripsCount: m.tripsCount,
          totalKm: m.totalKm,
          volvoKm: m.volvoKm ?? 0,
        })),
    [data, activeTarget, perMonthMinKm]
  );

  const hasVolvoSeries = useMemo(
    () => chartData.some((d) => d.volvoAvgGol != null || d.volvoAvgPlin != null),
    [chartData]
  );

  const summary = useMemo(() => {
    const valid = chartData.filter((d) => d.avgGol != null);
    const withinTarget = valid.filter((d) => (d.avgGol as number) <= activeTarget).length;
    const latest = valid[valid.length - 1];
    const latestDiff =
      latest && latest.avgGol != null ? latest.avgGol - activeTarget : null;
    return {
      validCount: valid.length,
      withinTarget,
      latest,
      latestDiff,
    };
  }, [chartData, activeTarget]);

  if (data.length === 0) {
    return null;
  }

  const isAllSelected = selectedMonths.includes('ALL') || selectedMonths.length === 0;
  const selectedLabel = !isAllSelected
    ? ` (${selectedMonths.length} ${selectedMonths.length === 1 ? 'lună' : 'luni'} sel.)`
    : '';

  const handleExportPdf = async () => {
    if (!sectionRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportSingleElementToPdf({
        element: sectionRef.current,
        title: hasVolvoSeries
          ? 'Evolutie Consum Lunar vs. Obiectiv (Foi Parcurs & Telematică)'
          : 'Evolutie Consum Lunar vs. Obiectiv',
        subtitle: `Obiectiv Gol: ${fmtRo(activeTarget, 2)} L/100 · Min ${minKmCtrl.value.toLocaleString('ro-RO')} km (${minKmCtrl.monthCount} luni) · ${chartData.length} luni afișate`,
        filename: `Evolutie_Consum_Obiectiv_${new Date().toISOString().slice(0, 10)}.pdf`,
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
      <div className="border-b border-slate-100 px-4 py-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
              <Target className="h-3.5 w-3.5" />
            </span>
            <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 whitespace-nowrap">
              Consum Lunar vs. Obiectiv{hasVolvoSeries ? ' (Foi Parcurs / Telematică)' : ''}
              {selectedLabel}
            </h3>
          </div>
          {summary.validCount > 0 && (
            <span className="text-[11px] font-mono-num text-slate-500 whitespace-nowrap">
              {summary.withinTarget}/{summary.validCount} luni în obiectiv
              {summary.latest && summary.latestDiff != null && (
                <>
                  {' · '}
                  <span
                    className={`font-semibold ${
                      summary.latestDiff <= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {summary.latest.shortLabel}:{' '}
                    {summary.latestDiff > 0
                      ? `+${fmtRo(summary.latestDiff, 2)}`
                      : fmtRo(summary.latestDiff, 2)}{' '}
                    L/100
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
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

          <label className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
              Obiectiv Gol (L/100):
            </span>
            <input
              type="number"
              step="0.1"
              min="10"
              max="50"
              value={activeTarget}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (!Number.isNaN(v) && v > 0) {
                  updatePref({ mode: 'custom', value: v });
                }
              }}
              aria-label="Obiectiv consum gol L/100 km"
              className="w-18 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1 text-right font-mono-num font-bold text-emerald-700 transition-colors focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </label>

          {pref.mode === 'custom' && defaultTargetGol != null && defaultTargetGol > 0 && (
            <button
              type="button"
              onClick={() =>
                updatePref({
                  mode: 'auto',
                  value: Math.round(defaultTargetGol * 100) / 100,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
              title="Folosește media normată ponderată a flotei"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Din Normat ({fmtRo(defaultTargetGol, 2)})</span>
            </button>
          )}

          <button
            type="button"
            data-pdf-hide="true"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf}
            title="Exportă graficul ca PDF"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <FileText className="h-3 w-3 text-red-700" />
            <span>{exportingPdf ? '...' : 'PDF'}</span>
          </button>
        </div>
      </div>

      <div className="p-3 sm:p-4">
        {chartData.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Nicio lună nu depășește pragul de {perMonthMinKm.toLocaleString('ro-RO')} km/lună.{' '}
            <button
              type="button"
              onClick={() => minKmCtrl.setValue(0)}
              className="font-semibold text-emerald-700 hover:underline"
            >
              Arată toate lunile
            </button>
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 10, right: 16, left: -12, bottom: 2 }}
                onClick={(state) => {
                  const payload = (
                    state as { activePayload?: TooltipPayloadItem[] } | null
                  )?.activePayload?.[0]?.payload;
                  if (payload && onSelectMonth) {
                    onSelectMonth(payload.monthKey);
                  }
                }}
              >
                <defs>
                  <linearGradient id="golAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0284c7" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickLine={false}
                  axisLine={false}
                  domain={[
                    (dataMin: number) => Math.max(0, Math.floor(Math.min(dataMin, activeTarget) - 2)),
                    (dataMax: number) => Math.ceil(Math.max(dataMax, activeTarget) + 2),
                  ]}
                  tickFormatter={(v: number) => `${v} L`}
                />
                <Tooltip content={<CustomTooltip />} />
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }}
                  iconType="line"
                />
                <ReferenceLine
                  y={activeTarget}
                  stroke="#059669"
                  strokeDasharray="6 4"
                  strokeWidth={2}
                  ifOverflow="extendDomain"
                  label={{
                    value: `Obiectiv ${fmtRo(activeTarget, 1)}`,
                    position: 'insideTopRight',
                    fill: '#059669',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
                {chartData.length === 1 ? (
                  <>
                    <Bar
                      dataKey="avgGol"
                      name="Gol Foi Parcurs (L/100)"
                      fill="#0284c7"
                      barSize={36}
                      radius={[6, 6, 0, 0]}
                      isAnimationActive={false}
                    />
                    {hasVolvoSeries && (
                      <Bar
                        dataKey="volvoAvgGol"
                        name="Gol Telematică (L/100)"
                        fill="#ea580c"
                        barSize={36}
                        radius={[6, 6, 0, 0]}
                        isAnimationActive={false}
                      />
                    )}
                    <Bar
                      dataKey="avgPlin"
                      name="Plin Foi Parcurs (L/100)"
                      fill="#334155"
                      barSize={36}
                      radius={[6, 6, 0, 0]}
                      isAnimationActive={false}
                    />
                    {hasVolvoSeries && (
                      <Bar
                        dataKey="volvoAvgPlin"
                        name="Plin Telematică (L/100)"
                        fill="#9a3412"
                        barSize={36}
                        radius={[6, 6, 0, 0]}
                        isAnimationActive={false}
                      />
                    )}
                  </>
                ) : (
                  <>
                    <Area
                      type="monotone"
                      dataKey="avgGol"
                      name="Gol Foi Parcurs (L/100)"
                      stroke="#0284c7"
                      strokeWidth={2.5}
                      fill="url(#golAreaGrad)"
                      dot={{ r: 3.5, fill: '#0284c7', strokeWidth: 1.5, stroke: '#ffffff' }}
                      activeDot={{ r: 5.5, fill: '#0284c7', stroke: '#ffffff', strokeWidth: 2 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                    {hasVolvoSeries && (
                      <Line
                        type="monotone"
                        dataKey="volvoAvgGol"
                        name="Gol Telematică (L/100)"
                        stroke="#ea580c"
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: '#ea580c', strokeWidth: 1.5, stroke: '#ffffff' }}
                        activeDot={{ r: 5.5, fill: '#ea580c', stroke: '#ffffff', strokeWidth: 2 }}
                        connectNulls
                        isAnimationActive={false}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="avgPlin"
                      name="Plin Foi Parcurs (L/100)"
                      stroke="#334155"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#334155' }}
                      activeDot={{ r: 5 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                    {hasVolvoSeries && (
                      <Line
                        type="monotone"
                        dataKey="volvoAvgPlin"
                        name="Plin Telematică (L/100)"
                        stroke="#c2410c"
                        strokeWidth={1.8}
                        strokeDasharray="4 3"
                        dot={{ r: 2.5, fill: '#c2410c' }}
                        activeDot={{ r: 4.5 }}
                        connectNulls
                        isAnimationActive={false}
                      />
                    )}
                  </>
                )}
                <Line
                  type="monotone"
                  dataKey="targetLine"
                  name="Obiectiv Stabilit (L/100)"
                  stroke="#059669"
                  strokeWidth={1.5}
                  strokeDasharray="5 5"
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
};

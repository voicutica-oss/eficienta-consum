import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calendar,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Layers,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  AnalizaDeptRow,
  AppStorageState,
  ComputedVolvoRow,
  CostCalculatorConfig,
  ExcludedDriverMap,
  LiquidatedDriverMap,
  MonthlyTrendPoint,
} from '../types/fleet';
import {
  computeMonthlyConsumptionTrend,
  filterGitsRecordsByMonths,
  fmtRo,
  getEffectiveTripMonthKey,
  isNonOperationalDept,
  normalizeDeptName,
  plate,
  resolveGitsTripDept,
  toggleMonthSelection,
} from '../utils/fleetEngine';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { MonthMultiSelect } from './MonthMultiSelect';

interface CostCalculatorViewProps {
  analizaRows: AnalizaDeptRow[];
  monthlyTrend: MonthlyTrendPoint[];
  fullState: AppStorageState;
  tonnageCoeff: number;
  comunitateMinDays: number;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers?: ExcludedDriverMap;
  volvoRows: ComputedVolvoRow[];
  allVolvoRows?: ComputedVolvoRow[];
  availableMonths: { key: string; label: string }[];
  selectedMonths: string[];
  onChangeMonths: (months: string[]) => void;
  include2025: boolean;
  onToggleInclude2025: (next: boolean) => void;
  departments: string[];
}

type SegmentScope = 'ALL' | string;
type KmSourceMode = 'standard' | 'live';

const STORAGE_KEY = 'cf_cost_calculator_by_dept_v2';
const MANUAL_FLEET_STORAGE_KEY = 'cf_cost_manual_fleet_v2';
const MANUAL_LEASING_STORAGE_KEY = 'cf_cost_manual_leasing_v1';
const AGGREGATE_ALL_STORAGE_KEY = 'cf_cost_aggregate_all_depts_v1';
const HIDE_CALC_STORAGE_KEY = 'cf_cost_hide_editors_v1';
const KM_MODE_STORAGE_KEY = 'cf_cost_km_mode_v1';

interface SegmentLiveTelemetry {
  activeTrucks: number;
  activeDrivers: number;
  avgKmPerTruckMonth: number;
  avgConsumptionL100: number;
  hasLiveFleetData: boolean;
}

function isExcludedCostDept(raw: unknown): boolean {
  const clean = normalizeDeptName(raw);
  if (!clean) return true;
  if (isNonOperationalDept(clean)) return true;
  if (clean === 'BUS' || clean.startsWith('BUS ') || clean.endsWith(' BUS')) return true;
  return /\b(BASCUL|BASCULA|BASCULE|BASCULANTA|BASCULANTE|CISTERNA|CISTERNE|STAFF|BUS|BUSURI|AUTOBUZ|AUTOBUZE|MICROBUZ|MICROBUZE)\b/i.test(
    clean
  );
}

function getDefaultKmForDept(scope: SegmentScope): number {
  const normScope = normalizeDeptName(scope);
  return normScope === 'INTERN' ? 8000 : 10000;
}

function getDefaultSegmentConfig(
  scope: SegmentScope,
  live: SegmentLiveTelemetry
): CostCalculatorConfig {
  const trucks = live.activeTrucks;
  const normScope = normalizeDeptName(scope);
  const isIntern = normScope === 'INTERN';
  const isCom = normScope === 'COMUNITATE';
  const isExtern = normScope === 'EXTERN';

  return {
    activeTrucks: trucks,
    activeDrivers: live.activeDrivers,
    avgKmPerTruckMonth: getDefaultKmForDept(scope),
    avgConsumptionL100: live.avgConsumptionL100,
    dieselPriceNetEur: isIntern ? 1.58 : isCom ? 1.56 : 1.60,
    adBluePerKmEur: 0.02,
    tollPerKmEur: isIntern ? 0.08 : isCom ? 0.31 : isExtern ? 0.26 : 0.24,
    leasingYears: 5,
    leasingPct: 70,
    leasingTractorEurMonth: 1850,
    leasingTrailerEurMonth: 400,
    rcaEurYear: 2200,
    cascoEurYear: 3200,
    cmrEurYear: isIntern ? 600 : 1400,
    driverSalaryEurMonth: 950,
    driverDiurnaEurMonth: isIntern ? 850 : isCom ? 2450 : isExtern ? 2100 : 1900,
    tesaTotalEurMonth: Math.max(1200, Math.round(trucks * 130)),
    volvoServiceEurMonth: isIntern ? 400 : 450,
    tiresEurMonth: isIntern ? 190 : 210,
    otherFixedEurMonth: isIntern ? 180 : 220,
    emptyKmPct: isIntern ? 14 : isCom ? 9 : isExtern ? 8 : 9,
    targetMarginPct: 7,
    includeFeb2027Excise: false,
    include2028Ets2: false,
  };
}

function loadSavedConfigs(): Record<string, CostCalculatorConfig> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadManualFleetFlags(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(MANUAL_FLEET_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadManualLeasingFlags(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(MANUAL_LEASING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadBooleanFlag(key: string, defaultVal: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return defaultVal;
  } catch {
    return defaultVal;
  }
}

function loadKmMode(): KmSourceMode {
  try {
    const raw = localStorage.getItem(KM_MODE_STORAGE_KEY);
    return raw === 'live' ? 'live' : 'standard';
  } catch {
    return 'standard';
  }
}

interface AutoLeasingStats {
  pct: number;
  leasedCount: number;
  knownYearCount: number;
  totalActivePlates: number;
  refYear: number;
  minYear: number;
  leasingYears: number;
  hasFleetYearData: boolean;
}

interface CostCategoryBreakdown {
  key: string;
  label: string;
  detail: string;
  color: string;
  monthlyFleet: number;
  monthlyPerTruck: number;
  perKm: number;
  sharePct: number;
}

interface CostCalculationResult {
  activeTrucks: number;
  activeDrivers: number;
  kmPerTruck: number;
  totalKmFleet: number;
  leasedTrucks: number;
  effectiveDieselEurL: number;
  effectiveTollEurKm: number;
  avgConsumptionL100: number;
  emptyKmPct: number;
  targetMarginPct: number;
  leasingPct: number;
  fuelMonthlyFleet: number;
  tollMonthlyFleet: number;
  driversMonthlyFleet: number;
  leasingMonthlyFleet: number;
  insMonthlyFleet: number;
  maintMonthlyFleet: number;
  tesaMonthlyFleet: number;
  otherMonthlyFleet: number;
  totalMonthlyFleet: number;
  costPerKmDriven: number;
  breakEvenBilledKm: number;
  recommendedPriceKm: number;
  monthlyRevenueBilled: number;
  monthlyProfit: number;
  categories: CostCategoryBreakdown[];
}

function computeCostBreakdown(cfg: CostCalculatorConfig): CostCalculationResult {
  const trucks = Math.max(1, cfg.activeTrucks);
  const drivers = Math.max(0, cfg.activeDrivers);
  const kmPerTruck = Math.max(100, cfg.avgKmPerTruckMonth);
  const totalKmFleet = trucks * kmPerTruck;
  const leasingPct = Math.max(0, Math.min(100, cfg.leasingPct));
  const leasedTrucks = trucks * (leasingPct / 100);

  const extraDiesel =
    (cfg.includeFeb2027Excise ? 0.14 : 0) + (cfg.include2028Ets2 ? 0.15 : 0);
  const effectiveDieselEurL = Math.max(0, cfg.dieselPriceNetEur + extraDiesel);
  const effectiveTollEurKm = Math.max(
    0,
    cfg.tollPerKmEur + (cfg.includeFeb2027Excise ? 0.02 : 0)
  );

  const fuelPerKm =
    (Math.max(0, cfg.avgConsumptionL100) / 100) * effectiveDieselEurL +
    Math.max(0, cfg.adBluePerKmEur);
  const fuelMonthlyFleet = fuelPerKm * totalKmFleet;
  const tollMonthlyFleet = effectiveTollEurKm * totalKmFleet;
  const driversMonthlyFleet =
    drivers * (Math.max(0, cfg.driverSalaryEurMonth) + Math.max(0, cfg.driverDiurnaEurMonth));
  const leasingMonthlyFleet =
    leasedTrucks *
    (Math.max(0, cfg.leasingTractorEurMonth) + Math.max(0, cfg.leasingTrailerEurMonth));
  const insMonthlyFleet =
    trucks *
    ((Math.max(0, cfg.rcaEurYear) +
      Math.max(0, cfg.cascoEurYear) +
      Math.max(0, cfg.cmrEurYear)) /
      12);
  const maintMonthlyFleet =
    trucks * (Math.max(0, cfg.volvoServiceEurMonth) + Math.max(0, cfg.tiresEurMonth));
  const tesaMonthlyFleet = Math.max(0, cfg.tesaTotalEurMonth);
  const otherMonthlyFleet = trucks * Math.max(0, cfg.otherFixedEurMonth);

  const totalMonthlyFleet =
    fuelMonthlyFleet +
    tollMonthlyFleet +
    driversMonthlyFleet +
    leasingMonthlyFleet +
    insMonthlyFleet +
    maintMonthlyFleet +
    tesaMonthlyFleet +
    otherMonthlyFleet;

  const costPerKmDriven = totalKmFleet > 0 ? totalMonthlyFleet / totalKmFleet : 0;
  const emptyKmPct = Math.max(0, Math.min(60, cfg.emptyKmPct));
  const emptyRatio = emptyKmPct / 100;
  const billedRatio = Math.max(0.1, 1 - emptyRatio);
  const breakEvenBilledKm = costPerKmDriven / billedRatio;
  const targetMarginPct = Math.max(0, cfg.targetMarginPct);
  const marginRatio = targetMarginPct / 100;
  const recommendedPriceKm = breakEvenBilledKm * (1 + marginRatio);
  const monthlyRevenueBilled = recommendedPriceKm * totalKmFleet * billedRatio;
  const monthlyProfit = monthlyRevenueBilled - totalMonthlyFleet;

  const rawCategories = [
    {
      key: 'fuel',
      label: 'Motorină & AdBlue',
      detail: `${fmtRo(cfg.avgConsumptionL100, 1)} L/100 × ${fmtRo(effectiveDieselEurL, 2)} €/L + AdBlue`,
      color: '#0f172a',
      monthlyFleet: fuelMonthlyFleet,
    },
    {
      key: 'drivers',
      label: 'Salarii Șoferi & Diurnă',
      detail: `${drivers} șoferi (${fmtRo(cfg.driverSalaryEurMonth, 0)} + ${fmtRo(cfg.driverDiurnaEurMonth, 0)} €)`,
      color: '#0284c7',
      monthlyFleet: driversMonthlyFleet,
    },
    {
      key: 'toll',
      label: 'Taxe de Drum (TollRo / UE)',
      detail: `${fmtRo(effectiveTollEurKm, 2)} €/km parcurs`,
      color: '#ea580c',
      monthlyFleet: tollMonthlyFleet,
    },
    {
      key: 'leasing',
      label: `Leasing Flotă (${fmtRo(leasingPct, 0)}%)`,
      detail: `${fmtRo(leasedTrucks, 1)} ansambluri × ${fmtRo(cfg.leasingTractorEurMonth + cfg.leasingTrailerEurMonth, 0)} €`,
      color: '#6366f1',
      monthlyFleet: leasingMonthlyFleet,
    },
    {
      key: 'maint',
      label: 'Întreținere Volvo & Anvelope',
      detail: `Service ${fmtRo(cfg.volvoServiceEurMonth, 0)} € + Anvelope ${fmtRo(cfg.tiresEurMonth, 0)} €`,
      color: '#d97706',
      monthlyFleet: maintMonthlyFleet,
    },
    {
      key: 'ins',
      label: 'Asigurări (RCA + CASCO + CMR)',
      detail: `${fmtRo((cfg.rcaEurYear + cfg.cascoEurYear + cfg.cmrEurYear) / 12, 0)} €/lună/cam.`,
      color: '#059669',
      monthlyFleet: insMonthlyFleet,
    },
    {
      key: 'tesa',
      label: 'Salarii TESA & Costuri Adiționale',
      detail: `TESA ${Math.round(tesaMonthlyFleet).toLocaleString('ro-RO')} € + ${fmtRo(cfg.otherFixedEurMonth, 0)} €/cam.`,
      color: '#64748b',
      monthlyFleet: tesaMonthlyFleet + otherMonthlyFleet,
    },
  ];

  const categories = rawCategories.map((cat) => ({
    ...cat,
    monthlyPerTruck: cat.monthlyFleet / trucks,
    perKm: totalKmFleet > 0 ? cat.monthlyFleet / totalKmFleet : 0,
    sharePct: totalMonthlyFleet > 0 ? (cat.monthlyFleet / totalMonthlyFleet) * 100 : 0,
  }));

  return {
    activeTrucks: trucks,
    activeDrivers: drivers,
    kmPerTruck,
    totalKmFleet,
    leasedTrucks,
    effectiveDieselEurL,
    effectiveTollEurKm,
    avgConsumptionL100: cfg.avgConsumptionL100,
    emptyKmPct,
    targetMarginPct,
    leasingPct,
    fuelMonthlyFleet,
    tollMonthlyFleet,
    driversMonthlyFleet,
    leasingMonthlyFleet,
    insMonthlyFleet,
    maintMonthlyFleet,
    tesaMonthlyFleet,
    otherMonthlyFleet,
    totalMonthlyFleet,
    costPerKmDriven,
    breakEvenBilledKm,
    recommendedPriceKm,
    monthlyRevenueBilled,
    monthlyProfit,
    categories,
  };
}

function aggregateDeptCostResults(
  items: { dept: string; cfg: CostCalculatorConfig; res: CostCalculationResult }[]
): CostCalculationResult {
  if (items.length === 0) {
    return computeCostBreakdown(
      getDefaultSegmentConfig('ALL', {
        activeTrucks: 168,
        activeDrivers: 170,
        avgKmPerTruckMonth: 10000,
        avgConsumptionL100: 29.5,
        hasLiveFleetData: false,
      })
    );
  }

  const activeTrucks = Math.max(
    1,
    items.reduce((acc, x) => acc + x.res.activeTrucks, 0)
  );
  const activeDrivers = items.reduce((acc, x) => acc + x.res.activeDrivers, 0);
  const totalKmFleet = Math.max(
    1,
    items.reduce((acc, x) => acc + x.res.totalKmFleet, 0)
  );
  const kmPerTruck = Math.round(totalKmFleet / activeTrucks);
  const leasedTrucks = items.reduce((acc, x) => acc + x.res.leasedTrucks, 0);
  const leasingPct = (leasedTrucks / activeTrucks) * 100;

  const fuelMonthlyFleet = items.reduce((acc, x) => acc + x.res.fuelMonthlyFleet, 0);
  const tollMonthlyFleet = items.reduce((acc, x) => acc + x.res.tollMonthlyFleet, 0);
  const driversMonthlyFleet = items.reduce((acc, x) => acc + x.res.driversMonthlyFleet, 0);
  const leasingMonthlyFleet = items.reduce((acc, x) => acc + x.res.leasingMonthlyFleet, 0);
  const insMonthlyFleet = items.reduce((acc, x) => acc + x.res.insMonthlyFleet, 0);
  const maintMonthlyFleet = items.reduce((acc, x) => acc + x.res.maintMonthlyFleet, 0);
  const tesaMonthlyFleet = items.reduce((acc, x) => acc + x.res.tesaMonthlyFleet, 0);
  const otherMonthlyFleet = items.reduce((acc, x) => acc + x.res.otherMonthlyFleet, 0);
  const totalMonthlyFleet =
    fuelMonthlyFleet +
    tollMonthlyFleet +
    driversMonthlyFleet +
    leasingMonthlyFleet +
    insMonthlyFleet +
    maintMonthlyFleet +
    tesaMonthlyFleet +
    otherMonthlyFleet;

  const costPerKmDriven = totalMonthlyFleet / totalKmFleet;
  const billedKmTotal = items.reduce(
    (acc, x) => acc + x.res.totalKmFleet * Math.max(0.1, 1 - x.res.emptyKmPct / 100),
    0
  );
  const emptyKmPct = Math.max(0, (1 - billedKmTotal / totalKmFleet) * 100);
  const breakEvenBilledKm = billedKmTotal > 0 ? totalMonthlyFleet / billedKmTotal : costPerKmDriven;
  const monthlyRevenueBilled = items.reduce((acc, x) => acc + x.res.monthlyRevenueBilled, 0);
  const recommendedPriceKm = billedKmTotal > 0 ? monthlyRevenueBilled / billedKmTotal : breakEvenBilledKm;
  const monthlyProfit = monthlyRevenueBilled - totalMonthlyFleet;
  const targetMarginPct =
    totalMonthlyFleet > 0 ? (monthlyProfit / totalMonthlyFleet) * 100 : 0;

  const effectiveDieselEurL =
    items.reduce((acc, x) => acc + x.res.effectiveDieselEurL * x.res.totalKmFleet, 0) /
    totalKmFleet;
  const effectiveTollEurKm = tollMonthlyFleet / totalKmFleet;
  const avgConsumptionL100 =
    items.reduce((acc, x) => acc + x.res.avgConsumptionL100 * x.res.totalKmFleet, 0) /
    totalKmFleet;

  const rawCategories = [
    {
      key: 'fuel',
      label: 'Motorină & AdBlue',
      detail: `${fmtRo(avgConsumptionL100, 1)} L/100 mediu · ${fmtRo(effectiveDieselEurL, 2)} €/L`,
      color: '#0f172a',
      monthlyFleet: fuelMonthlyFleet,
    },
    {
      key: 'drivers',
      label: 'Salarii Șoferi & Diurnă',
      detail: `${activeDrivers} șoferi pe ${items.length} departamente`,
      color: '#0284c7',
      monthlyFleet: driversMonthlyFleet,
    },
    {
      key: 'toll',
      label: 'Taxe de Drum (TollRo / UE)',
      detail: `${fmtRo(effectiveTollEurKm, 2)} €/km mediu ponderat`,
      color: '#ea580c',
      monthlyFleet: tollMonthlyFleet,
    },
    {
      key: 'leasing',
      label: `Leasing Flotă (${fmtRo(leasingPct, 0)}%)`,
      detail: `${fmtRo(leasedTrucks, 1)} / ${activeTrucks} cam. în leasing`,
      color: '#6366f1',
      monthlyFleet: leasingMonthlyFleet,
    },
    {
      key: 'maint',
      label: 'Întreținere Volvo & Anvelope',
      detail: `${Math.round(maintMonthlyFleet / activeTrucks).toLocaleString('ro-RO')} €/lună/cam. mediu`,
      color: '#d97706',
      monthlyFleet: maintMonthlyFleet,
    },
    {
      key: 'ins',
      label: 'Asigurări (RCA + CASCO + CMR)',
      detail: `${Math.round(insMonthlyFleet / activeTrucks).toLocaleString('ro-RO')} €/lună/cam. mediu`,
      color: '#059669',
      monthlyFleet: insMonthlyFleet,
    },
    {
      key: 'tesa',
      label: 'Salarii TESA & Costuri Adiționale',
      detail: `TESA ${Math.round(tesaMonthlyFleet).toLocaleString('ro-RO')} € + adiționale`,
      color: '#64748b',
      monthlyFleet: tesaMonthlyFleet + otherMonthlyFleet,
    },
  ];

  const categories = rawCategories.map((cat) => ({
    ...cat,
    monthlyPerTruck: cat.monthlyFleet / activeTrucks,
    perKm: cat.monthlyFleet / totalKmFleet,
    sharePct: totalMonthlyFleet > 0 ? (cat.monthlyFleet / totalMonthlyFleet) * 100 : 0,
  }));

  return {
    activeTrucks,
    activeDrivers,
    kmPerTruck,
    totalKmFleet,
    leasedTrucks,
    effectiveDieselEurL,
    effectiveTollEurKm,
    avgConsumptionL100,
    emptyKmPct,
    targetMarginPct,
    leasingPct,
    fuelMonthlyFleet,
    tollMonthlyFleet,
    driversMonthlyFleet,
    leasingMonthlyFleet,
    insMonthlyFleet,
    maintMonthlyFleet,
    tesaMonthlyFleet,
    otherMonthlyFleet,
    totalMonthlyFleet,
    costPerKmDriven,
    breakEvenBilledKm,
    recommendedPriceKm,
    monthlyRevenueBilled,
    monthlyProfit,
    categories,
  };
}

function telemetryFromTrendPoints(
  points: MonthlyTrendPoint[],
  scope: SegmentScope,
  fallbackAnalizaRows: AnalizaDeptRow[]
): SegmentLiveTelemetry {
  const normScope = normalizeDeptName(scope);
  const isIntern = normScope === 'INTERN';
  const fallbackTrucks = isIntern
    ? 18
    : normScope === 'COMUNITATE'
      ? 45
      : normScope === 'EXTERN'
        ? 105
        : scope === 'ALL'
          ? 168
          : 10;
  const fallbackDrivers = isIntern
    ? 18
    : normScope === 'COMUNITATE'
      ? 48
      : normScope === 'EXTERN'
        ? 108
        : scope === 'ALL'
          ? 170
          : 10;
  const fallbackKm = getDefaultKmForDept(scope);
  const fallbackCons = isIntern ? 30.5 : 29.5;

  const minMonthKm = points.length === 1 ? 100 : isIntern ? 500 : 2500;
  const resolvePointKm = (m: MonthlyTrendPoint): number => {
    if (scope !== 'ALL' && m.totalKm > 0) return m.totalKm;
    return Math.max(m.totalKm, m.volvoKm ?? 0);
  };
  const validMonths = points.filter((m) => resolvePointKm(m) >= minMonthKm);
  const used = validMonths.length > 0 ? validMonths : points;

  if (used.length > 0) {
    const avgTrucks = Math.max(
      1,
      Math.round(
        used.reduce((acc, m) => acc + (m.activeTruckCount ?? m.truckCount ?? 0), 0) / used.length
      )
    );
    const avgDrivers = Math.max(
      1,
      Math.round(
        used.reduce((acc, m) => acc + (m.activeDriverCount ?? m.driverCount ?? 0), 0) /
          used.length
      )
    );
    const avgMonthlyKm =
      used.reduce((acc, m) => acc + resolvePointKm(m), 0) / used.length;
    const avgKmPerTruck = Math.max(500, Math.round(avgMonthlyKm / Math.max(1, avgTrucks)));

    let consNum = 0;
    let consDen = 0;
    for (const m of used) {
      const plin =
        m.avgPlin != null && m.avgPlin > 0
          ? m.avgPlin
          : m.volvoAvgPlin != null && m.volvoAvgPlin > 0
            ? m.volvoAvgPlin
            : null;
      const w = resolvePointKm(m);
      if (plin != null && w > 0) {
        consNum += plin * w;
        consDen += w;
      }
    }
    const rowMatch =
      scope === 'ALL'
        ? fallbackAnalizaRows
        : fallbackAnalizaRows.filter((r) => normalizeDeptName(r.departament) === normScope);
    const avgCons =
      consDen > 0
        ? Math.round((consNum / consDen) * 10) / 10
        : rowMatch[0]?.condusPlinGits
          ? Math.round(rowMatch[0].condusPlinGits * 10) / 10
          : fallbackCons;

    return {
      activeTrucks: avgTrucks,
      activeDrivers: avgDrivers,
      avgKmPerTruckMonth: avgKmPerTruck,
      avgConsumptionL100: avgCons,
      hasLiveFleetData: avgMonthlyKm > 0,
    };
  }

  return {
    activeTrucks: fallbackTrucks,
    activeDrivers: fallbackDrivers,
    avgKmPerTruckMonth: fallbackKm,
    avgConsumptionL100: fallbackCons,
    hasLiveFleetData: false,
  };
}

interface NumberInputFieldProps {
  label: string;
  value: number;
  onChange: (val: number) => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
}

const NumberInputField: React.FC<NumberInputFieldProps> = ({
  label,
  value,
  onChange,
  unit,
  step = 1,
  min = 0,
  max,
  hint,
}) => (
  <label className="flex flex-col gap-1 text-xs">
    <div className="flex items-center justify-between gap-2">
      <span className="font-medium text-slate-700 truncate" title={label}>
        {label}
      </span>
      {hint && <span className="text-[10px] text-slate-400 shrink-0">{hint}</span>}
    </div>
    <div className="relative flex items-center">
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (!Number.isFinite(parsed)) {
            onChange(min);
            return;
          }
          const clamped = max != null ? Math.min(max, Math.max(min, parsed)) : Math.max(min, parsed);
          onChange(clamped);
        }}
        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-2.5 pr-12 text-right font-mono-num font-semibold text-slate-900 tabular-nums focus:border-emerald-700 focus:bg-white focus:outline-none"
      />
      {unit && (
        <span className="pointer-events-none absolute right-2.5 text-[10px] font-medium text-slate-400">
          {unit}
        </span>
      )}
    </div>
  </label>
);

interface CompactTableInputProps {
  value: number;
  onChange: (val: number) => void;
  step?: number;
  min?: number;
  max?: number;
  ariaLabel: string;
  widthClass?: string;
}

const CompactTableInput: React.FC<CompactTableInputProps> = ({
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  ariaLabel,
  widthClass = 'w-16',
}) => (
  <input
    type="number"
    aria-label={ariaLabel}
    step={step}
    min={min}
    max={max}
    value={Number.isFinite(value) ? value : 0}
    onChange={(e) => {
      const parsed = Number(e.target.value);
      if (!Number.isFinite(parsed)) {
        onChange(min);
        return;
      }
      const clamped = max != null ? Math.min(max, Math.max(min, parsed)) : Math.max(min, parsed);
      onChange(clamped);
    }}
    className={`${widthClass} rounded-md border border-slate-200 bg-slate-50/80 px-1.5 py-1 text-right font-mono-num text-[11px] font-semibold text-slate-900 tabular-nums focus:border-emerald-700 focus:bg-white focus:outline-none`}
  />
);

interface MonthlyCostRow {
  monthKey: string;
  label: string;
  shortLabel: string;
  trucks: number;
  drivers: number;
  totalKm: number;
  kmPerTruck: number;
  consumptionL100: number;
  fuelPerKm: number;
  tollPerKm: number;
  variablePerKm: number;
  fixedAndStaffPerKm: number;
  costPerKmDriven: number;
  breakEvenBilledKm: number;
  recommendedPriceKm: number;
  totalMonthlyFleet: number;
  isSelected: boolean;
  hasCustomOverride: boolean;
}

export const CostCalculatorView: React.FC<CostCalculatorViewProps> = ({
  analizaRows,
  fullState,
  tonnageCoeff,
  comunitateMinDays,
  liquidatedDrivers,
  excludedDrivers,
  volvoRows,
  allVolvoRows,
  availableMonths,
  selectedMonths,
  onChangeMonths,
  include2025,
  onToggleInclude2025,
  departments,
}) => {
  const operationalDepartments = useMemo<string[]>(() => {
    const priority = ['EXTERN', 'COMUNITATE', 'INTERN'];
    const set = new Set<string>();
    for (const raw of departments) {
      const d = normalizeDeptName(raw);
      if (!d || d === 'ALL' || isExcludedCostDept(d)) continue;
      set.add(d);
    }
    for (const r of analizaRows) {
      const d = normalizeDeptName(r.departament);
      if (!d || d === 'ALL' || isExcludedCostDept(d)) continue;
      set.add(d);
    }
    if (set.size === 0) {
      priority.forEach((d) => set.add(d));
    }
    const ordered: string[] = [];
    for (const p of priority) {
      if (set.has(p)) {
        ordered.push(p);
        set.delete(p);
      }
    }
    return [...ordered, ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [departments, analizaRows]);

  const [scope, setScope] = useState<SegmentScope>('EXTERN');
  const [savedConfigs, setSavedConfigs] = useState<Record<string, CostCalculatorConfig>>(() =>
    loadSavedConfigs()
  );
  const [manualFleetMap, setManualFleetMap] = useState<Record<string, boolean>>(() =>
    loadManualFleetFlags()
  );
  const [manualLeasingMap, setManualLeasingMap] = useState<Record<string, boolean>>(() =>
    loadManualLeasingFlags()
  );
  const [aggregateAllFromDepts, setAggregateAllFromDepts] = useState<boolean>(() =>
    loadBooleanFlag(AGGREGATE_ALL_STORAGE_KEY, true)
  );
  const [hideCalculation, setHideCalculation] = useState<boolean>(() =>
    loadBooleanFlag(HIDE_CALC_STORAGE_KEY, false)
  );
  const [kmMode, setKmMode] = useState<KmSourceMode>(() => loadKmMode());
  const [copiedBanner, setCopiedBanner] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const captureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scope !== 'ALL' && !operationalDepartments.includes(scope)) {
      setScope(operationalDepartments[0] ?? 'ALL');
    }
  }, [scope, operationalDepartments]);

  const isAllPeriod = selectedMonths.includes('ALL') || selectedMonths.length === 0;
  const selectedPeriodKey = isAllPeriod ? 'ALL' : selectedMonths.slice().sort().join(',');
  const periodStorageKey = selectedPeriodKey === 'ALL' ? scope : `${scope}::${selectedPeriodKey}`;

  const periodLabel = isAllPeriod
    ? include2025
      ? 'Tot anul (+ 2025)'
      : 'Tot anul'
    : selectedMonths.length === 1
      ? availableMonths.find((m) => m.key === selectedMonths[0])?.label || selectedMonths[0]
      : `${selectedMonths.length} luni selectate`;

  const explicit2025Selected =
    !isAllPeriod && selectedMonths.some((m) => m.startsWith('2025-'));
  const show2025Timeline = include2025 || explicit2025Selected;

  const allScopesToCompute = useMemo<SegmentScope[]>(
    () => ['ALL', ...operationalDepartments],
    [operationalDepartments]
  );

  // Full chronological monthly trends + active plate index (strictly excluding BASCULE, CISTERNA, STAFF, BUS)
  const { allMonthsTrendByScope, activePlatesByScopeAndMonth, fleetPlatesByScope } = useMemo(() => {
    const gitsAllPeriod = filterGitsRecordsByMonths(
      fullState.gits,
      ['ALL'],
      show2025Timeline,
      true,
      { state: fullState, comunitateMinDays }
    ).filter((g) => !isExcludedCostDept(resolveGitsTripDept(g, fullState, comunitateMinDays)));

    const volvoSource = (allVolvoRows && allVolvoRows.length > 0 ? allVolvoRows : volvoRows).filter(
      (x) =>
        (!x.r.monthKey || !x.r.monthKey.startsWith('2025-') || show2025Timeline) &&
        !isExcludedCostDept(x.c.dep || x.c.z)
    );

    const out: Record<string, MonthlyTrendPoint[]> = {};
    const platesByScopeMonth: Record<string, Record<string, Set<string>>> = {};
    const fleetByScope: Record<string, Set<string>> = { ALL: new Set<string>() };

    for (const s of allScopesToCompute) {
      platesByScopeMonth[s] = {};
      if (!fleetByScope[s]) fleetByScope[s] = new Set<string>();
    }

    for (const [rawPl, fl] of Object.entries(fullState.fleet)) {
      if (!fl || fl.vanduta || fl.exclusDinCalcul || isExcludedCostDept(fl.d)) continue;
      const pKey = plate(rawPl);
      if (!pKey) continue;
      const dName = normalizeDeptName(fl.d);
      fleetByScope.ALL.add(pKey);
      if (dName && fleetByScope[dName]) {
        fleetByScope[dName].add(pKey);
      }
    }

    const plateMonthDepts = new Map<string, Set<string>>();
    for (const g of gitsAllPeriod) {
      const mk = getEffectiveTripMonthKey(g);
      const pKey = plate(g.a);
      if (!mk || !pKey) continue;
      const td = resolveGitsTripDept(g, fullState, comunitateMinDays);
      const key = `${mk}|${pKey}`;
      let set = plateMonthDepts.get(key);
      if (!set) {
        set = new Set<string>();
        plateMonthDepts.set(key, set);
      }
      set.add(td);
    }

    for (const s of allScopesToCompute) {
      const gitsScoped =
        s === 'ALL'
          ? gitsAllPeriod
          : gitsAllPeriod.filter((g) => resolveGitsTripDept(g, fullState, comunitateMinDays) === s);
      const volvoScoped =
        s === 'ALL'
          ? volvoSource.map((x) => x.r)
          : volvoSource
              .filter((x) => {
                const mk = x.r.monthKey;
                const pKey = x.c.pl || plate(x.r.c);
                const gitsDepts = mk && pKey ? plateMonthDepts.get(`${mk}|${pKey}`) : undefined;
                if (gitsDepts && gitsDepts.size > 0) {
                  return gitsDepts.has(s);
                }
                return normalizeDeptName(x.c.dep || x.c.z) === s;
              })
              .map((x) => x.r);

      const addActivePlate = (mk: string | null | undefined, rawPl: string) => {
        if (!mk) return;
        const pKey = plate(rawPl);
        if (!pKey) return;
        const fl = fullState.fleet[pKey];
        if (fl?.vanduta || fl?.exclusDinCalcul || isExcludedCostDept(fl?.d)) return;
        if (!platesByScopeMonth[s][mk]) platesByScopeMonth[s][mk] = new Set<string>();
        platesByScopeMonth[s][mk].add(pKey);
      };

      for (const g of gitsScoped) {
        addActivePlate(getEffectiveTripMonthKey(g), g.a);
      }
      for (const v of volvoScoped) {
        addActivePlate(v.monthKey, v.c);
      }

      out[s] = computeMonthlyConsumptionTrend(gitsScoped, {
        fleet: fullState.fleet,
        dept: fullState.dept,
        deptHistory: fullState.deptHistory,
        tonnageCoeff,
        normRules: fullState.normRules,
        volvo: volvoScoped,
        liquidatedDrivers,
        excludedDrivers,
        comunitateMinDays,
      }).filter((m) => Math.max(m.totalKm, m.volvoKm ?? 0) > 0);
    }

    return {
      allMonthsTrendByScope: out,
      activePlatesByScopeAndMonth: platesByScopeMonth,
      fleetPlatesByScope: fleetByScope,
    };
  }, [
    allScopesToCompute,
    fullState,
    show2025Timeline,
    allVolvoRows,
    volvoRows,
    comunitateMinDays,
    tonnageCoeff,
    liquidatedDrivers,
    excludedDrivers,
  ]);

  const activeOperationalDepts = useMemo(() => {
    const withData = operationalDepartments.filter((d) => {
      const trend = allMonthsTrendByScope[d] || [];
      if (isAllPeriod) {
        return trend.length > 0 || Boolean(savedConfigs[d]);
      }
      return (
        trend.some((m) => selectedMonths.includes(m.monthKey)) ||
        Boolean(savedConfigs[`${d}::${selectedPeriodKey}`])
      );
    });
    return withData.length > 0 ? withData : operationalDepartments;
  }, [
    operationalDepartments,
    allMonthsTrendByScope,
    savedConfigs,
    isAllPeriod,
    selectedMonths,
    selectedPeriodKey,
  ]);

  // Live telemetry strictly for the checked months (or full period when Tot anul is selected)
  const liveByScope = useMemo<Record<string, SegmentLiveTelemetry>>(() => {
    const out: Record<string, SegmentLiveTelemetry> = {};
    for (const s of allScopesToCompute) {
      const fullTrend = allMonthsTrendByScope[s] || [];
      const filteredTrend = isAllPeriod
        ? fullTrend
        : fullTrend.filter((m) => selectedMonths.includes(m.monthKey));
      out[s] = telemetryFromTrendPoints(filteredTrend, s, analizaRows);
    }
    return out;
  }, [allScopesToCompute, allMonthsTrendByScope, isAllPeriod, selectedMonths, analizaRows]);

  const annualLiveByScope = useMemo<Record<string, SegmentLiveTelemetry>>(() => {
    const out: Record<string, SegmentLiveTelemetry> = {};
    for (const s of allScopesToCompute) {
      out[s] = telemetryFromTrendPoints(allMonthsTrendByScope[s] || [], s, analizaRows);
    }
    return out;
  }, [allScopesToCompute, allMonthsTrendByScope, analizaRows]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedConfigs));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedConfigs]);

  useEffect(() => {
    try {
      localStorage.setItem(MANUAL_FLEET_STORAGE_KEY, JSON.stringify(manualFleetMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [manualFleetMap]);

  useEffect(() => {
    try {
      localStorage.setItem(MANUAL_LEASING_STORAGE_KEY, JSON.stringify(manualLeasingMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [manualLeasingMap]);

  useEffect(() => {
    try {
      localStorage.setItem(AGGREGATE_ALL_STORAGE_KEY, String(aggregateAllFromDepts));
    } catch {
      // Ignore storage quota errors
    }
  }, [aggregateAllFromDepts]);

  useEffect(() => {
    try {
      localStorage.setItem(HIDE_CALC_STORAGE_KEY, String(hideCalculation));
    } catch {
      // Ignore storage quota errors
    }
  }, [hideCalculation]);

  useEffect(() => {
    try {
      localStorage.setItem(KM_MODE_STORAGE_KEY, kmMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [kmMode]);

  useEffect(() => {
    if (!copiedBanner) return;
    const t = setTimeout(() => setCopiedBanner(null), 2600);
    return () => clearTimeout(t);
  }, [copiedBanner]);

  const computeAutoLeasingStats = (
    targetScope: SegmentScope,
    monthKeys: string[] | null,
    leasingYearsInput: number
  ): AutoLeasingStats => {
    const leasingYears = Math.max(0, Math.round(leasingYearsInput));
    let refYear = 0;

    if (monthKeys && monthKeys.length > 0) {
      for (const mk of monthKeys) {
        const y = parseInt(mk.slice(0, 4), 10);
        if (Number.isFinite(y) && y > refYear) refYear = y;
      }
    } else {
      const scopeTrend = allMonthsTrendByScope[targetScope] || allMonthsTrendByScope.ALL || [];
      for (const pt of scopeTrend) {
        const y = parseInt(pt.monthKey.slice(0, 4), 10);
        if (Number.isFinite(y) && y > refYear) refYear = y;
      }
    }
    if (!refYear) {
      refYear = new Date().getFullYear();
    }

    const minYear = leasingYears > 0 ? refYear - leasingYears + 1 : refYear + 100;
    const scopeMap = activePlatesByScopeAndMonth[targetScope] || {};
    const tripPlates = new Set<string>();

    if (monthKeys && monthKeys.length > 0) {
      for (const mk of monthKeys) {
        const set = scopeMap[mk];
        if (set) {
          set.forEach((p) => tripPlates.add(p));
        }
      }
    } else {
      for (const set of Object.values(scopeMap)) {
        set.forEach((p) => tripPlates.add(p));
      }
    }

    const evaluateSet = (set: Set<string>) => {
      let totalActivePlates = 0;
      let knownYearCount = 0;
      let leasedCount = 0;
      set.forEach((pl) => {
        const fl = fullState.fleet[pl];
        if (fl?.vanduta || fl?.exclusDinCalcul || isExcludedCostDept(fl?.d)) return;
        totalActivePlates += 1;
        if (fl?.y != null && Number.isFinite(fl.y) && fl.y > 1990) {
          knownYearCount += 1;
          if (leasingYears > 0 && fl.y >= minYear) {
            leasedCount += 1;
          }
        }
      });
      return { totalActivePlates, knownYearCount, leasedCount };
    };

    let stats = evaluateSet(tripPlates);
    if (stats.knownYearCount === 0) {
      const fallbackSet = fleetPlatesByScope[targetScope] || new Set<string>();
      const fallbackStats = evaluateSet(fallbackSet);
      if (fallbackStats.knownYearCount > 0) {
        stats = fallbackStats;
      }
    }

    const pct =
      stats.knownYearCount > 0
        ? Math.round((stats.leasedCount / stats.knownYearCount) * 1000) / 10
        : 70;

    return {
      pct,
      leasedCount: stats.leasedCount,
      knownYearCount: stats.knownYearCount,
      totalActivePlates: stats.totalActivePlates,
      refYear,
      minYear,
      leasingYears,
      hasFleetYearData: stats.knownYearCount > 0,
    };
  };

  const buildEffectiveConfig = (
    s: SegmentScope,
    periodKey: string,
    live: SegmentLiveTelemetry,
    annualLive: SegmentLiveTelemetry,
    forceLiveKm = false,
    periodMonthKeys: string[] | null = isAllPeriod ? null : selectedMonths
  ): CostCalculatorConfig => {
    const key = periodKey === 'ALL' ? s : `${s}::${periodKey}`;
    const baseSaved = savedConfigs[s];
    const periodSaved = periodKey === 'ALL' ? undefined : savedConfigs[key];
    const defaults = getDefaultSegmentConfig(s, annualLive);
    const merged: CostCalculatorConfig = {
      ...defaults,
      ...(baseSaved ?? {}),
      ...(periodSaved ?? {}),
    };
    merged.leasingYears = Math.max(0, Math.round(merged.leasingYears ?? 5));

    const isManualFleet = Boolean(manualFleetMap[key]);
    if (!isManualFleet && live.hasLiveFleetData) {
      merged.activeTrucks = live.activeTrucks;
      merged.activeDrivers = live.activeDrivers;
      merged.avgConsumptionL100 = live.avgConsumptionL100;
      merged.avgKmPerTruckMonth =
        forceLiveKm || kmMode === 'live' ? live.avgKmPerTruckMonth : getDefaultKmForDept(s);
    } else if (!isManualFleet) {
      merged.avgKmPerTruckMonth = getDefaultKmForDept(s);
    }

    const isManualLeasing = Boolean(manualLeasingMap[key]);
    if (!isManualLeasing) {
      const autoLeasing = computeAutoLeasingStats(s, periodMonthKeys, merged.leasingYears);
      if (autoLeasing.hasFleetYearData) {
        merged.leasingPct = autoLeasing.pct;
      }
    }

    return merged;
  };

  const currentLive = liveByScope[scope] || liveByScope.ALL;
  const currentAnnualLive = annualLiveByScope[scope] || annualLiveByScope.ALL;
  const cfg = useMemo<CostCalculatorConfig>(
    () =>
      buildEffectiveConfig(
        scope,
        selectedPeriodKey,
        currentLive,
        currentAnnualLive,
        !isAllPeriod && kmMode === 'live'
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      savedConfigs,
      manualFleetMap,
      manualLeasingMap,
      scope,
      selectedPeriodKey,
      currentLive,
      currentAnnualLive,
      kmMode,
      isAllPeriod,
      selectedMonths,
      activePlatesByScopeAndMonth,
      fullState.fleet,
    ]
  );

  const currentLeasingStats = useMemo(
    () =>
      computeAutoLeasingStats(
        scope,
        isAllPeriod ? null : selectedMonths,
        cfg.leasingYears
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, isAllPeriod, selectedMonths, cfg.leasingYears, activePlatesByScopeAndMonth, fullState.fleet]
  );

  const isAggregatedAllView = scope === 'ALL' && aggregateAllFromDepts;
  const isCurrentPeriodManualFleet = Boolean(manualFleetMap[periodStorageKey]);
  const isCurrentPeriodManualLeasing = Boolean(manualLeasingMap[periodStorageKey]);
  const hasCurrentPeriodCustomCost =
    selectedPeriodKey !== 'ALL' && Boolean(savedConfigs[periodStorageKey]);

  const updateDeptCfg = (
    targetScope: SegmentScope,
    patch: Partial<CostCalculatorConfig>,
    isFleetFieldEdit = false,
    isLeasingFieldEdit = false
  ) => {
    const targetPeriodKey =
      selectedPeriodKey === 'ALL' ? targetScope : `${targetScope}::${selectedPeriodKey}`;
    const targetLive = liveByScope[targetScope] || currentLive;
    const targetAnnual = annualLiveByScope[targetScope] || currentAnnualLive;
    const baseCfg = buildEffectiveConfig(targetScope, selectedPeriodKey, targetLive, targetAnnual);

    if (isFleetFieldEdit) {
      setManualFleetMap((prev) => ({ ...prev, [targetPeriodKey]: true }));
    }
    if (isLeasingFieldEdit) {
      setManualLeasingMap((prev) => ({ ...prev, [targetPeriodKey]: true }));
    }
    setSavedConfigs((prev) => ({
      ...prev,
      [targetPeriodKey]: { ...baseCfg, ...patch },
    }));
  };

  const updateCfg = (
    patch: Partial<CostCalculatorConfig>,
    isFleetFieldEdit = false,
    isLeasingFieldEdit = false
  ) => {
    updateDeptCfg(scope, patch, isFleetFieldEdit, isLeasingFieldEdit);
  };

  const syncAutoLeasing = (targetScope: SegmentScope) => {
    const targetPeriodKey =
      selectedPeriodKey === 'ALL' ? targetScope : `${targetScope}::${selectedPeriodKey}`;
    setManualLeasingMap((prev) => {
      const next = { ...prev };
      delete next[targetPeriodKey];
      return next;
    });
    const targetLive = liveByScope[targetScope] || currentLive;
    const targetAnnual = annualLiveByScope[targetScope] || currentAnnualLive;
    const currentYears =
      savedConfigs[targetPeriodKey]?.leasingYears ?? savedConfigs[targetScope]?.leasingYears ?? 5;
    const autoStats = computeAutoLeasingStats(
      targetScope,
      isAllPeriod ? null : selectedMonths,
      currentYears
    );
    if (savedConfigs[targetPeriodKey]) {
      const baseCfg = buildEffectiveConfig(targetScope, selectedPeriodKey, targetLive, targetAnnual);
      setSavedConfigs((prev) => ({
        ...prev,
        [targetPeriodKey]: {
          ...baseCfg,
          leasingPct: autoStats.hasFleetYearData ? autoStats.pct : baseCfg.leasingPct,
        },
      }));
    }
  };

  const handleUpdateAllLeasingYears = (rawYears: number) => {
    const years = Math.max(0, Math.min(12, Math.round(rawYears)));
    setSavedConfigs((prev) => {
      const next = { ...prev };
      for (const s of allScopesToCompute) {
        const key = selectedPeriodKey === 'ALL' ? s : `${s}::${selectedPeriodKey}`;
        const sLive = liveByScope[s] || currentLive;
        const sAnnual = annualLiveByScope[s] || currentAnnualLive;
        const baseCfg = buildEffectiveConfig(s, selectedPeriodKey, sLive, sAnnual);
        next[key] = { ...baseCfg, leasingYears: years };
      }
      return next;
    });
  };

  const copyGroupToAllDepts = (label: string, patch: Partial<CostCalculatorConfig>) => {
    setSavedConfigs((prev) => {
      const next = { ...prev };
      for (const d of operationalDepartments) {
        const key = selectedPeriodKey === 'ALL' ? d : `${d}::${selectedPeriodKey}`;
        const dLive = liveByScope[d] || currentLive;
        const dAnnual = annualLiveByScope[d] || currentAnnualLive;
        const baseCfg = buildEffectiveConfig(d, selectedPeriodKey, dLive, dAnnual);
        next[key] = { ...baseCfg, ...patch };
      }
      return next;
    });
    setCopiedBanner(`Setările „${label}” au fost aplicate pe toate departamentele.`);
  };

  const syncWithLiveFleet = () => {
    setManualFleetMap((prev) => {
      const next = { ...prev };
      delete next[periodStorageKey];
      return next;
    });
    if (savedConfigs[periodStorageKey]) {
      setSavedConfigs((prev) => ({
        ...prev,
        [periodStorageKey]: {
          ...cfg,
          activeTrucks: currentLive.activeTrucks,
          activeDrivers: currentLive.activeDrivers,
          avgKmPerTruckMonth:
            kmMode === 'live' ? currentLive.avgKmPerTruckMonth : getDefaultKmForDept(scope),
          avgConsumptionL100: currentLive.avgConsumptionL100,
        },
      }));
    }
  };

  const resetScopeDefaults = () => {
    setManualFleetMap((prev) => {
      const next = { ...prev };
      delete next[periodStorageKey];
      return next;
    });
    setManualLeasingMap((prev) => {
      const next = { ...prev };
      delete next[periodStorageKey];
      return next;
    });
    setSavedConfigs((prev) => {
      const next = { ...prev };
      delete next[periodStorageKey];
      return next;
    });
  };

  // Independent department matrix calculations for the active period
  const divisionComparison = useMemo(() => {
    return operationalDepartments.map((d) => {
      const dLive = liveByScope[d] || {
        activeTrucks: 10,
        activeDrivers: 10,
        avgKmPerTruckMonth: getDefaultKmForDept(d),
        avgConsumptionL100: 29.5,
        hasLiveFleetData: false,
      };
      const dAnnual = annualLiveByScope[d] || dLive;
      const dCfg = buildEffectiveConfig(d, selectedPeriodKey, dLive, dAnnual);
      const dRes = computeCostBreakdown(dCfg);
      const dPeriodKey = selectedPeriodKey === 'ALL' ? d : `${d}::${selectedPeriodKey}`;
      const isManualLeasing = Boolean(manualLeasingMap[dPeriodKey]);
      const dLeasingStats = computeAutoLeasingStats(
        d,
        isAllPeriod ? null : selectedMonths,
        dCfg.leasingYears
      );
      const hasCustom = Boolean(
        savedConfigs[d] || (selectedPeriodKey !== 'ALL' && savedConfigs[`${d}::${selectedPeriodKey}`])
      );
      return {
        dept: d,
        live: dLive,
        cfg: dCfg,
        res: dRes,
        leasingStats: dLeasingStats,
        isManualLeasing,
        hasCustom,
        inAllAggregate: activeOperationalDepts.includes(d),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    operationalDepartments,
    activeOperationalDepts,
    liveByScope,
    annualLiveByScope,
    selectedPeriodKey,
    selectedMonths,
    isAllPeriod,
    savedConfigs,
    manualFleetMap,
    manualLeasingMap,
    kmMode,
    activePlatesByScopeAndMonth,
    fullState.fleet,
  ]);

  const computePeriodResultForScope = (
    targetScope: SegmentScope,
    feb2027Override?: boolean,
    ets2028Override?: boolean
  ): CostCalculationResult => {
    if (targetScope === 'ALL' && aggregateAllFromDepts) {
      const deptItems = divisionComparison
        .filter((x) => x.inAllAggregate)
        .map((x) => {
          const overriddenCfg: CostCalculatorConfig = {
            ...x.cfg,
            includeFeb2027Excise: feb2027Override ?? x.cfg.includeFeb2027Excise,
            include2028Ets2: ets2028Override ?? x.cfg.include2028Ets2,
          };
          return {
            dept: x.dept,
            cfg: overriddenCfg,
            res: computeCostBreakdown(overriddenCfg),
          };
        });
      return aggregateDeptCostResults(deptItems);
    }
    const targetCfg: CostCalculatorConfig = {
      ...cfg,
      includeFeb2027Excise: feb2027Override ?? cfg.includeFeb2027Excise,
      include2028Ets2: ets2028Override ?? cfg.include2028Ets2,
    };
    return computeCostBreakdown(targetCfg);
  };

  const result = useMemo(
    () => computePeriodResultForScope(scope),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, aggregateAllFromDepts, divisionComparison, cfg]
  );

  const feb2027Result = useMemo(
    () => computePeriodResultForScope(scope, true, false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, aggregateAllFromDepts, divisionComparison, cfg]
  );

  const ets2028Result = useMemo(
    () => computePeriodResultForScope(scope, true, true),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, aggregateAllFromDepts, divisionComparison, cfg]
  );

  const globalLeasingYears =
    divisionComparison.find((d) => d.inAllAggregate)?.cfg.leasingYears ?? cfg.leasingYears ?? 5;
  const allLeasingStats = useMemo(
    () =>
      computeAutoLeasingStats(
        'ALL',
        isAllPeriod ? null : selectedMonths,
        globalLeasingYears
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isAllPeriod, selectedMonths, globalLeasingYears, activePlatesByScopeAndMonth, fullState.fleet]
  );

  // Month-by-month breakdown strictly for the checked months (+ full chip list for selecting/unselecting)
  const monthlyBreakdown = useMemo<{
    availableChips: { monthKey: string; label: string; shortLabel: string }[];
    rows: MonthlyCostRow[];
    avgCostKm: number;
    avgBreakEvenKm: number;
    avgRecommendedKm: number;
    totalPeriodKm: number;
    totalPeriodCostEur: number;
    minPriceMonth: MonthlyCostRow | null;
    maxPriceMonth: MonthlyCostRow | null;
  }>(() => {
    const fullTrend = allMonthsTrendByScope[scope] || [];
    const availableChips = fullTrend.map((pt) => ({
      monthKey: pt.monthKey,
      label: pt.label,
      shortLabel: pt.shortLabel,
    }));
    const trend = isAllPeriod
      ? fullTrend
      : fullTrend.filter((pt) => selectedMonths.includes(pt.monthKey));

    const rows: MonthlyCostRow[] = trend.map((pt) => {
      let res: CostCalculationResult;
      let hasCustomOverride = Boolean(savedConfigs[`${scope}::${pt.monthKey}`]);

      if (scope === 'ALL' && aggregateAllFromDepts) {
        const deptItems: { dept: string; cfg: CostCalculatorConfig; res: CostCalculationResult }[] = [];
        for (const d of activeOperationalDepts) {
          const dPt = (allMonthsTrendByScope[d] || []).find((m) => m.monthKey === pt.monthKey);
          if (!dPt) continue;
          const dLive = telemetryFromTrendPoints([dPt], d, analizaRows);
          const dAnnual = annualLiveByScope[d] || dLive;
          const dCfg = buildEffectiveConfig(d, pt.monthKey, dLive, dAnnual, true, [pt.monthKey]);
          deptItems.push({ dept: d, cfg: dCfg, res: computeCostBreakdown(dCfg) });
          if (savedConfigs[`${d}::${pt.monthKey}`]) {
            hasCustomOverride = true;
          }
        }
        if (deptItems.length > 0) {
          res = aggregateDeptCostResults(deptItems);
        } else {
          const mLive = telemetryFromTrendPoints([pt], 'ALL', analizaRows);
          const mCfg = buildEffectiveConfig(
            'ALL',
            pt.monthKey,
            mLive,
            annualLiveByScope.ALL,
            true,
            [pt.monthKey]
          );
          res = computeCostBreakdown(mCfg);
        }
      } else {
        const mLive = telemetryFromTrendPoints([pt], scope, analizaRows);
        const mCfg = buildEffectiveConfig(
          scope,
          pt.monthKey,
          mLive,
          annualLiveByScope[scope] || mLive,
          true,
          [pt.monthKey]
        );
        res = computeCostBreakdown(mCfg);
      }

      const fuelPerKm = res.totalKmFleet > 0 ? res.fuelMonthlyFleet / res.totalKmFleet : 0;
      const tollPerKm = res.totalKmFleet > 0 ? res.tollMonthlyFleet / res.totalKmFleet : 0;
      const fixedAndStaffPerKm =
        res.totalKmFleet > 0
          ? (res.driversMonthlyFleet +
              res.leasingMonthlyFleet +
              res.insMonthlyFleet +
              res.maintMonthlyFleet +
              res.tesaMonthlyFleet +
              res.otherMonthlyFleet) /
            res.totalKmFleet
          : 0;

      return {
        monthKey: pt.monthKey,
        label: pt.label,
        shortLabel: pt.shortLabel,
        trucks: res.activeTrucks,
        drivers: res.activeDrivers,
        totalKm: res.totalKmFleet,
        kmPerTruck: res.kmPerTruck,
        consumptionL100: res.avgConsumptionL100,
        fuelPerKm,
        tollPerKm,
        variablePerKm: Number((fuelPerKm + tollPerKm).toFixed(3)),
        fixedAndStaffPerKm: Number(fixedAndStaffPerKm.toFixed(3)),
        costPerKmDriven: Number(res.costPerKmDriven.toFixed(3)),
        breakEvenBilledKm: Number(res.breakEvenBilledKm.toFixed(3)),
        recommendedPriceKm: Number(res.recommendedPriceKm.toFixed(3)),
        totalMonthlyFleet: res.totalMonthlyFleet,
        isSelected: !isAllPeriod && selectedMonths.includes(pt.monthKey),
        hasCustomOverride,
      };
    });

    const totalPeriodKm = rows.reduce((acc, r) => acc + r.totalKm, 0);
    const totalPeriodCostEur = rows.reduce((acc, r) => acc + r.totalMonthlyFleet, 0);
    const avgCostKm = totalPeriodKm > 0 ? totalPeriodCostEur / totalPeriodKm : 0;
    const avgBreakEvenKm =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.breakEvenBilledKm, 0) / rows.length
        : 0;
    const avgRecommendedKm =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.recommendedPriceKm, 0) / rows.length
        : 0;

    const meaningfulRows = rows.filter((r) => r.kmPerTruck >= 2500);
    const pool = meaningfulRows.length > 0 ? meaningfulRows : rows;
    let minPriceMonth: MonthlyCostRow | null = null;
    let maxPriceMonth: MonthlyCostRow | null = null;
    for (const r of pool) {
      if (!minPriceMonth || r.recommendedPriceKm < minPriceMonth.recommendedPriceKm) {
        minPriceMonth = r;
      }
      if (!maxPriceMonth || r.recommendedPriceKm > maxPriceMonth.recommendedPriceKm) {
        maxPriceMonth = r;
      }
    }

    return {
      availableChips,
      rows,
      avgCostKm,
      avgBreakEvenKm,
      avgRecommendedKm,
      totalPeriodKm,
      totalPeriodCostEur,
      minPriceMonth,
      maxPriceMonth,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    allMonthsTrendByScope,
    scope,
    aggregateAllFromDepts,
    activeOperationalDepts,
    annualLiveByScope,
    analizaRows,
    savedConfigs,
    manualFleetMap,
    manualLeasingMap,
    isAllPeriod,
    selectedMonths,
    activePlatesByScopeAndMonth,
    fullState.fleet,
  ]);

  const handleToggleMonthCheck = (monthKey: string) => {
    onChangeMonths(toggleMonthSelection(selectedMonths, monthKey));
  };

  const handleToggleSingleMonth = (monthKey: string) => {
    if (!isAllPeriod && selectedMonths.length === 1 && selectedMonths[0] === monthKey) {
      onChangeMonths(['ALL']);
    } else {
      onChangeMonths([monthKey]);
    }
  };

  const handleToggleAllRegulatory = (
    field: 'includeFeb2027Excise' | 'include2028Ets2',
    checked: boolean
  ) => {
    if (isAggregatedAllView) {
      copyGroupToAllDepts(
        field === 'includeFeb2027Excise' ? 'Scenariu Feb 2027' : 'Scenariu ETS2 2028',
        { [field]: checked }
      );
    } else {
      updateCfg({ [field]: checked });
    }
  };

  const allFeb2027Checked = isAggregatedAllView
    ? divisionComparison.every((d) => d.cfg.includeFeb2027Excise)
    : cfg.includeFeb2027Excise;
  const allEts2028Checked = isAggregatedAllView
    ? divisionComparison.every((d) => d.cfg.include2028Ets2)
    : cfg.include2028Ets2;

  const handleExportPdf = async () => {
    if (!captureRef.current || exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportSingleElementToPdf({
        element: captureRef.current,
        title: `Calculator Costuri & Tarif Minim / KM — ${scope === 'ALL' ? 'Toata Flota Volvo' : scope}`,
        subtitle: `Perioada: ${periodLabel} · ${result.activeTrucks} camioane Volvo · ${fmtRo(result.leasingPct, 0)}% leasing · ${result.kmPerTruck.toLocaleString('ro-RO')} km/cam/luna`,
        filename: `Calculator_Costuri_KM_${scope}_${selectedPeriodKey}_${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
            Calculator Costuri &amp; Tarif Minim / KM (Flotă Volvo)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Rulaj implicit: <span className="font-semibold text-slate-700">8.000 km INTERN</span> /{' '}
            <span className="font-semibold text-slate-700">10.000 km EXTERN</span> · Perioadă:{' '}
            <span className="font-semibold text-slate-700">{periodLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setHideCalculation((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              hideCalculation
                ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {hideCalculation ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{hideCalculation ? 'Arată modulul de calcul' : 'Ascunde modulul de calcul'}</span>
          </button>

          <MonthMultiSelect
            availableMonths={availableMonths}
            selectedMonths={selectedMonths}
            onChangeMonths={onChangeMonths}
            include2025={include2025}
            onToggleInclude2025={onToggleInclude2025}
          />

          <div className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope('ALL')}
              className={`rounded-lg px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                scope === 'ALL'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Toată Flota
            </button>
            {operationalDepartments.map((deptName) => (
              <button
                key={deptName}
                type="button"
                onClick={() => setScope(deptName)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  scope === deptName
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {deptName}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setKmMode('standard')}
              title="Folosește 8.000 km/lună pe INTERN și 10.000 km/lună pe EXTERN/COMUNITATE"
              className={`rounded-lg px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                kmMode === 'standard'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              8k / 10k KM
            </button>
            <button
              type="button"
              onClick={() => setKmMode('live')}
              title="Folosește media reală de km din cursele importate"
              className={`rounded-lg px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                kmMode === 'live'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              KM Reali
            </button>
          </div>

          {!isAggregatedAllView && currentLive.hasLiveFleetData && isCurrentPeriodManualFleet && (
            <button
              type="button"
              onClick={syncWithLiveFleet}
              title="Revenire la sincronizarea automată cu datele reale ale lunii selectate"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100/70 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sync flotă</span>
            </button>
          )}

          {!isAggregatedAllView && (
            <button
              type="button"
              onClick={resetScopeDefaults}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{hasCurrentPeriodCustomCost ? 'Reset lună' : `Reset ${scope}`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-red-700" />
            <span>{exportingPdf ? '...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>

      {copiedBanner && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
              {copiedBanner}
            </div>
          )}

          {/* Quick Multi-Check Month Strip */}
          {monthlyBreakdown.availableChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white px-3 py-2 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
              <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                Luni incluse în calcul:
              </span>
              <button
                type="button"
                onClick={() => onChangeMonths(['ALL'])}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  isAllPeriod
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                }`}
              >
                Tot anul ({monthlyBreakdown.availableChips.length})
              </button>
              {monthlyBreakdown.availableChips.map((m) => {
                const checked = !isAllPeriod && selectedMonths.includes(m.monthKey);
                return (
                  <button
                    key={m.monthKey}
                    type="button"
                    onClick={() => handleToggleMonthCheck(m.monthKey)}
                    title={
                      checked
                        ? `Debifează ${m.label} din calcul`
                        : `Bifează ${m.label} pentru a o include în calcul`
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                      checked
                        ? 'bg-emerald-700 text-white font-semibold shadow-2xs'
                        : 'bg-slate-50 text-slate-700 border border-slate-200/70 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border ${
                        checked
                          ? 'border-emerald-200 bg-emerald-600 text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                    <span>{m.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div ref={captureRef} className="space-y-4">
            {/* Top KPI Strip: Result Pricing & Future Impact */}
            <section
              data-pdf-block="true"
              className="grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4 divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)]"
            >
              <div className="min-w-0 p-4">
                <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
                  Cost Real / KM Parcurs ({scope === 'ALL' ? 'Flotă' : scope})
                </div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-slate-900 whitespace-nowrap tabular-nums">
                  {fmtRo(result.costPerKmDriven, 2)}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">€/km</span>
                </div>
                <div className="mt-1 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                  {Math.round(result.totalMonthlyFleet / Math.max(1, result.activeTrucks)).toLocaleString('ro-RO')} €/cam./lună ·{' '}
                  {result.kmPerTruck.toLocaleString('ro-RO')} km/cam.
                </div>
              </div>

              <div className="min-w-0 p-4">
                <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
                  Prag Rentabilitate (Break-Even)
                </div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-amber-700 whitespace-nowrap tabular-nums">
                  {fmtRo(result.breakEvenBilledKm, 2)}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">€/km facturat</span>
                </div>
                <div className="mt-1 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                  Include {fmtRo(result.emptyKmPct, 0)}% dislocare / km goi neplătiți
                </div>
              </div>

              <div className="min-w-0 p-4 bg-emerald-50/40">
                <div className="text-xs font-semibold text-emerald-800 whitespace-nowrap truncate">
                  Preț Minim Recomandat ({isAllPeriod ? 'Medie' : periodLabel})
                </div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                  {fmtRo(result.recommendedPriceKm, 2)}{' '}
                  <span className="text-xs font-sans font-normal text-emerald-700/80">€/km</span>
                </div>
                <div className="mt-1 text-[11px] font-mono-num text-emerald-800/80 whitespace-nowrap truncate tabular-nums">
                  Marjă {fmtRo(result.targetMarginPct, 1)}% · +
                  {Math.round(result.monthlyProfit / Math.max(1, result.activeTrucks)).toLocaleString('ro-RO')} €/cam./lună
                </div>
              </div>

              <div className="min-w-0 p-4">
                <div className="text-xs font-medium text-slate-500 whitespace-nowrap truncate">
                  Proiecție 2027–2028 (Preț Minim)
                </div>
                <div className="mt-1 font-mono-num text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                  Feb ’27:{' '}
                  <span className="text-orange-700">{fmtRo(feb2027Result.recommendedPriceKm, 2)}</span>{' '}
                  <span className="text-slate-300">·</span> Ian ’28:{' '}
                  <span className="text-red-700">{fmtRo(ets2028Result.recommendedPriceKm, 2)}</span>
                </div>
                <div className="mt-1 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                  Total cheltuieli: {Math.round(result.totalMonthlyFleet).toLocaleString('ro-RO')} €/lună
                </div>
              </div>
            </section>

            {/* Future Regulations Scenario Switches */}
            {!hideCalculation && (
              <div
                data-pdf-hide="true"
                className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.035)] flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="font-semibold text-slate-800">
                  Scenariu reglementări viitoare ({isAggregatedAllView ? 'aplicat pe toate departamentele' : scope}):
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={allFeb2027Checked}
                      onChange={(e) =>
                        handleToggleAllRegulatory('includeFeb2027Excise', e.target.checked)
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-orange-600"
                    />
                    <span>
                      <span className="font-semibold text-slate-900">Din 1 Feb 2027:</span> expirare reducere 25% acciză RO (+0,14 €/L) &amp; indexare taxe UE (+0,02 €/km)
                    </span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={allEts2028Checked}
                      onChange={(e) => handleToggleAllRegulatory('include2028Ets2', e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-red-600"
                    />
                    <span>
                      <span className="font-semibold text-slate-900">Din 1 Ian 2028 (ETS2):</span> taxă carbon motorină (+0,15 €/L)
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* Full-Width Editable Department Cost Matrix */}
            {!hideCalculation && (
              <section
                data-pdf-block="true"
                className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
              >
                <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Layers className="h-4 w-4 text-emerald-700" />
                      <span>Setare Costuri pe Departamente &amp; Tarif Minim ({periodLabel})</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Editează direct costurile pe departament pentru departamentele operaționale sau apasă pe departament pentru setările complete
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      title="Calculează automat procentul de camioane în leasing din anul fabricației (camioane cu an ≥ anul de referință - durată + 1)"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-xs font-semibold text-indigo-900 whitespace-nowrap"
                    >
                      <span>Rate leasing:</span>
                      <CompactTableInput
                        ariaLabel="Durată rate leasing (ani)"
                        value={globalLeasingYears}
                        step={1}
                        min={0}
                        max={12}
                        widthClass="w-11"
                        onChange={(v) => handleUpdateAllLeasingYears(v)}
                      />
                      <span>ani</span>
                      {allLeasingStats.hasFleetYearData && (
                        <span className="font-mono-num text-[11px] font-normal text-indigo-700">
                          (an ≥{allLeasingStats.minYear} · auto {fmtRo(allLeasingStats.pct, 1)}%)
                        </span>
                      )}
                    </label>

                    {scope === 'ALL' && (
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800">
                        <input
                          type="checkbox"
                          checked={aggregateAllFromDepts}
                          onChange={(e) => setAggregateAllFromDepts(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
                        />
                        <span>„Toată Flota” agregă automat departamentele</span>
                      </label>
                    )}

                    <button
                      type="button"
                      data-pdf-hide="true"
                      onClick={() => setHideCalculation(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                      <span>Ascunde modulul de calcul</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Departament</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">KM / cam.</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Leasing %</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Cap Tractor (€)</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Diurnă Șofer (€)</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">TESA (€/lună)</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Service Volvo (€)</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Motorină (€/L)</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Taxe (€/km)</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">KM Goi %</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Marjă %</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Cost / KM</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Break-Even</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right whitespace-nowrap text-emerald-800">
                          Tarif Minim
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {divisionComparison.map(
                        ({
                          dept,
                          live,
                          cfg: dCfg,
                          res: dRes,
                          leasingStats: dLeasingStats,
                          isManualLeasing,
                          hasCustom,
                        }) => {
                        const isActiveDept = scope === dept;
                        return (
                          <tr
                            key={dept}
                            className={`transition-colors ${
                              isActiveDept ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="px-3.5 py-2.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setScope(dept)}
                                className="text-left group"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`font-bold ${
                                      isActiveDept
                                        ? 'text-emerald-800 underline decoration-emerald-400 underline-offset-2'
                                        : 'text-slate-900 group-hover:text-emerald-700'
                                    }`}
                                  >
                                    {dept}
                                  </span>
                                  {hasCustom && (
                                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                      editat
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono-num text-slate-500 tabular-nums">
                                  {dCfg.activeTrucks} cam. · {dCfg.activeDrivers} șof. · {fmtRo(dCfg.avgConsumptionL100, 1)} L/100
                                </div>
                              </button>
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`KM medii ${dept}`}
                                value={dCfg.avgKmPerTruckMonth}
                                step={250}
                                min={500}
                                widthClass="w-18"
                                onChange={(v) => updateDeptCfg(dept, { avgKmPerTruckMonth: Math.round(v) }, true)}
                              />
                              {live.hasLiveFleetData && (
                                <div className="text-[10px] font-mono-num text-slate-400">
                                  real: {live.avgKmPerTruckMonth.toLocaleString('ro-RO')}
                                </div>
                              )}
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Leasing % ${dept}`}
                                value={dCfg.leasingPct}
                                step={1}
                                max={100}
                                widthClass="w-14"
                                onChange={(v) => updateDeptCfg(dept, { leasingPct: v }, false, true)}
                              />
                              {isManualLeasing && dLeasingStats.hasFleetYearData ? (
                                <button
                                  type="button"
                                  onClick={() => syncAutoLeasing(dept)}
                                  title={`Revino la calculul automat (${dCfg.leasingYears} ani, an ≥ ${dLeasingStats.minYear}): ${dLeasingStats.leasedCount}/${dLeasingStats.knownYearCount} cam.`}
                                  className="block ml-auto text-[10px] font-mono-num text-amber-700 hover:underline"
                                >
                                  auto: {fmtRo(dLeasingStats.pct, 1)}%
                                </button>
                              ) : dLeasingStats.hasFleetYearData ? (
                                <div
                                  title={`Calculat automat pe ${dCfg.leasingYears} ani (an fabricație ≥ ${dLeasingStats.minYear})`}
                                  className="text-[10px] font-mono-num text-indigo-600"
                                >
                                  {dLeasingStats.leasedCount}/{dLeasingStats.knownYearCount} (≥{dLeasingStats.minYear})
                                </div>
                              ) : null}
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Leasing Cap Tractor ${dept}`}
                                value={dCfg.leasingTractorEurMonth}
                                step={50}
                                widthClass="w-16"
                                onChange={(v) => updateDeptCfg(dept, { leasingTractorEurMonth: v })}
                              />
                              <div className="text-[10px] font-mono-num text-slate-400">
                                +{dCfg.leasingTrailerEurMonth}€ rem.
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Diurna sofer ${dept}`}
                                value={dCfg.driverDiurnaEurMonth}
                                step={50}
                                widthClass="w-16"
                                onChange={(v) => updateDeptCfg(dept, { driverDiurnaEurMonth: v })}
                              />
                              <div className="text-[10px] font-mono-num text-slate-400">
                                +{dCfg.driverSalaryEurMonth}€ sal.
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`TESA ${dept}`}
                                value={dCfg.tesaTotalEurMonth}
                                step={250}
                                widthClass="w-17"
                                onChange={(v) => updateDeptCfg(dept, { tesaTotalEurMonth: v })}
                              />
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Service Volvo ${dept}`}
                                value={dCfg.volvoServiceEurMonth}
                                step={20}
                                widthClass="w-15"
                                onChange={(v) => updateDeptCfg(dept, { volvoServiceEurMonth: v })}
                              />
                              <div className="text-[10px] font-mono-num text-slate-400">
                                +{dCfg.tiresEurMonth}€ anv.
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Motorina ${dept}`}
                                value={dCfg.dieselPriceNetEur}
                                step={0.02}
                                widthClass="w-15"
                                onChange={(v) => updateDeptCfg(dept, { dieselPriceNetEur: v })}
                              />
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Taxe drum ${dept}`}
                                value={dCfg.tollPerKmEur}
                                step={0.01}
                                widthClass="w-14"
                                onChange={(v) => updateDeptCfg(dept, { tollPerKmEur: v })}
                              />
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`KM goi % ${dept}`}
                                value={dCfg.emptyKmPct}
                                step={1}
                                max={60}
                                widthClass="w-12"
                                onChange={(v) => updateDeptCfg(dept, { emptyKmPct: v })}
                              />
                            </td>
                            <td className="px-2 py-2.5 text-right whitespace-nowrap">
                              <CompactTableInput
                                ariaLabel={`Marja % ${dept}`}
                                value={dCfg.targetMarginPct}
                                step={0.5}
                                max={50}
                                widthClass="w-12"
                                onChange={(v) => updateDeptCfg(dept, { targetMarginPct: v })}
                              />
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap tabular-nums">
                              {fmtRo(dRes.costPerKmDriven, 2)} €
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono-num font-semibold text-amber-700 whitespace-nowrap tabular-nums">
                              {fmtRo(dRes.breakEvenBilledKm, 2)} €
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap tabular-nums bg-emerald-50/30">
                              {fmtRo(dRes.recommendedPriceKm, 2)} €/km
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Main Split: Left Editable Cost Inputs (optional collapsible) | Right Visual Breakdown & Detailed Table */}
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-start">
              {!hideCalculation && (
                <div className="xl:col-span-5 space-y-4">
                  {isAggregatedAllView ? (
                    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                          Mod Agregat: Toată Flota (din Departamente)
                        </h3>
                        <span className="font-mono-num text-[11px] font-semibold text-emerald-700">
                          {result.activeTrucks} cam. · {result.totalKmFleet.toLocaleString('ro-RO')} km/lună
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Valorile pentru <span className="font-semibold text-slate-900">Toată Flota</span>{' '}
                        însumează automat cheltuielile și kilometrii din departamentele operaționale ({activeOperationalDepts.join(', ')}).
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {operationalDepartments.map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setScope(d)}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/60 transition-colors"
                          >
                            Editează complet {d}
                          </button>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>Vrei un set unic global în loc de suma departamentelor?</span>
                        <button
                          type="button"
                          onClick={() => setAggregateAllFromDepts(false)}
                          className="font-semibold text-slate-800 underline underline-offset-2 hover:text-emerald-700 shrink-0"
                        >
                          Treci la editare manuală
                        </button>
                      </div>
                    </section>
                  ) : (
                    <>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800">
                          Editezi departamentul:{' '}
                          <span className="text-emerald-800">
                            {scope === 'ALL' ? 'Toată Flota (manual)' : scope}
                          </span>
                        </span>
                        {scope === 'ALL' && (
                          <button
                            type="button"
                            onClick={() => setAggregateAllFromDepts(true)}
                            className="text-[11px] font-semibold text-emerald-700 hover:underline"
                          >
                            Revino la agregare din dept.
                          </button>
                        )}
                      </div>

                      {/* Group 1: Flota & Rulaj */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            1. Flotă Volvo &amp; Rulaj ({isAllPeriod ? 'Default' : periodLabel})
                          </h3>
                          <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap">
                            {result.totalKmFleet.toLocaleString('ro-RO')} km/lună
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <NumberInputField
                            label="Camioane active"
                            value={cfg.activeTrucks}
                            onChange={(v) => updateCfg({ activeTrucks: Math.max(1, Math.round(v)) }, true)}
                            unit="cam."
                            min={1}
                          />
                          <NumberInputField
                            label="Șoferi activi"
                            value={cfg.activeDrivers}
                            onChange={(v) => updateCfg({ activeDrivers: Math.max(0, Math.round(v)) }, true)}
                            unit="șof."
                            min={0}
                          />
                          <NumberInputField
                            label="KM medii / camion / lună"
                            value={cfg.avgKmPerTruckMonth}
                            onChange={(v) =>
                              updateCfg({ avgKmPerTruckMonth: Math.max(100, Math.round(v)) }, true)
                            }
                            unit="km"
                            step={250}
                            min={100}
                            hint={
                              currentLive.hasLiveFleetData
                                ? `Real: ${currentLive.avgKmPerTruckMonth.toLocaleString('ro-RO')}`
                                : undefined
                            }
                          />
                          <NumberInputField
                            label="Consum mediu Volvo"
                            value={cfg.avgConsumptionL100}
                            onChange={(v) => updateCfg({ avgConsumptionL100: v }, true)}
                            unit="L/100"
                            step={0.1}
                            min={15}
                            max={60}
                          />
                        </div>
                      </section>

                      {/* Group 2: Leasing */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            2. Leasing ({scope})
                          </h3>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono-num text-[11px] font-semibold text-indigo-700">
                              {fmtRo(result.leasedTrucks, 1)} / {cfg.activeTrucks} cam.
                            </span>
                            {scope !== 'ALL' && (
                              <button
                                type="button"
                                onClick={() =>
                                  copyGroupToAllDepts('Leasing', {
                                    leasingYears: cfg.leasingYears,
                                    leasingTractorEurMonth: cfg.leasingTractorEurMonth,
                                    leasingTrailerEurMonth: cfg.leasingTrailerEurMonth,
                                  })
                                }
                                title="Aplică durata leasingului și ratele pe toate departamentele (păstrând calculul automat al procentului pe fiecare flotă)"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                <span>Toate dept.</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <NumberInputField
                            label="Durată rate leasing"
                            value={cfg.leasingYears}
                            onChange={(v) => updateCfg({ leasingYears: Math.round(v) })}
                            unit="ani"
                            step={1}
                            min={0}
                            max={12}
                            hint={`an ≥ ${currentLeasingStats.minYear}`}
                          />
                          <NumberInputField
                            label="Procent flotă leasing"
                            value={cfg.leasingPct}
                            onChange={(v) => updateCfg({ leasingPct: v }, false, true)}
                            unit="%"
                            step={1}
                            min={0}
                            max={100}
                            hint={
                              isCurrentPeriodManualLeasing
                                ? 'Manual'
                                : currentLeasingStats.hasFleetYearData
                                  ? 'Auto din flotă'
                                  : undefined
                            }
                          />
                          <NumberInputField
                            label="Leasing Cap Tractor"
                            value={cfg.leasingTractorEurMonth}
                            onChange={(v) => updateCfg({ leasingTractorEurMonth: v })}
                            unit="€/lună"
                            step={50}
                          />
                          <NumberInputField
                            label="Leasing Semiremorcă"
                            value={cfg.leasingTrailerEurMonth}
                            onChange={(v) => updateCfg({ leasingTrailerEurMonth: v })}
                            unit="€/lună"
                            step={20}
                          />
                        </div>
                        {currentLeasingStats.hasFleetYearData && (
                          <div className="rounded-lg bg-indigo-50/60 border border-indigo-100 px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2">
                            <span className="text-indigo-900">
                              Auto ({cfg.leasingYears} ani, an ≥{currentLeasingStats.minYear}):{' '}
                              <span className="font-mono-num font-bold">
                                {currentLeasingStats.leasedCount}/{currentLeasingStats.knownYearCount} cam. ={' '}
                                {fmtRo(currentLeasingStats.pct, 1)}%
                              </span>
                            </span>
                            {isCurrentPeriodManualLeasing && (
                              <button
                                type="button"
                                onClick={() => syncAutoLeasing(scope)}
                                className="font-semibold text-indigo-700 underline underline-offset-2 hover:text-indigo-900"
                              >
                                Revino la auto
                              </button>
                            )}
                          </div>
                        )}
                        <div className="text-[11px] font-mono-num text-slate-500 flex items-center justify-between pt-0.5">
                          <span>Mediat pe departament ({fmtRo(cfg.leasingPct, 1)}%):</span>
                          <span className="font-semibold text-slate-800">
                            {Math.round(result.leasingMonthlyFleet / Math.max(1, cfg.activeTrucks)).toLocaleString('ro-RO')} €/camion/lună ·{' '}
                            {fmtRo(result.leasingMonthlyFleet / Math.max(1, result.totalKmFleet), 3)} €/km
                          </span>
                        </div>
                      </section>

                      {/* Group 3: Asigurari RCA, CASCO, CMR */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            3. Asigurări Anuale ({scope})
                          </h3>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono-num text-[11px] text-slate-500">
                              {Math.round(result.insMonthlyFleet / Math.max(1, cfg.activeTrucks)).toLocaleString('ro-RO')} €/cam./lună
                            </span>
                            {scope !== 'ALL' && (
                              <button
                                type="button"
                                onClick={() =>
                                  copyGroupToAllDepts('Asigurări', {
                                    rcaEurYear: cfg.rcaEurYear,
                                    cascoEurYear: cfg.cascoEurYear,
                                    cmrEurYear: cfg.cmrEurYear,
                                  })
                                }
                                title="Aplică asigurările pe toate departamentele"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                <span>Toate dept.</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <NumberInputField
                            label="Asigurare RCA"
                            value={cfg.rcaEurYear}
                            onChange={(v) => updateCfg({ rcaEurYear: v })}
                            unit="€/an"
                            step={50}
                          />
                          <NumberInputField
                            label="Asigurare CASCO"
                            value={cfg.cascoEurYear}
                            onChange={(v) => updateCfg({ cascoEurYear: v })}
                            unit="€/an"
                            step={100}
                          />
                          <NumberInputField
                            label="Asigurare CMR"
                            value={cfg.cmrEurYear}
                            onChange={(v) => updateCfg({ cmrEurYear: v })}
                            unit="€/an"
                            step={50}
                          />
                        </div>
                      </section>

                      {/* Group 4: Salarii Soferi & TESA */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            4. Salarii Șoferi, Diurnă &amp; TESA ({scope})
                          </h3>
                          <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap">
                            TESA: {Math.round(cfg.tesaTotalEurMonth / Math.max(1, cfg.activeTrucks))} €/cam.
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <NumberInputField
                            label="Salariu brut+taxe șofer"
                            value={cfg.driverSalaryEurMonth}
                            onChange={(v) => updateCfg({ driverSalaryEurMonth: v })}
                            unit="€/lună"
                            step={50}
                          />
                          <NumberInputField
                            label="Diurnă + cazare/schimb"
                            value={cfg.driverDiurnaEurMonth}
                            onChange={(v) => updateCfg({ driverDiurnaEurMonth: v })}
                            unit="€/lună"
                            step={50}
                          />
                          <NumberInputField
                            label={`Salarii TESA (${scope})`}
                            value={cfg.tesaTotalEurMonth}
                            onChange={(v) => updateCfg({ tesaTotalEurMonth: v })}
                            unit="€/lună"
                            step={250}
                          />
                        </div>
                      </section>

                      {/* Group 5: Intretinere Volvo & Costuri Aditionale */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            5. Întreținere Volvo &amp; Adiționale ({scope})
                          </h3>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono-num text-[11px] text-slate-500">
                              {fmtRo((result.maintMonthlyFleet + result.otherMonthlyFleet) / Math.max(1, result.totalKmFleet), 3)} €/km
                            </span>
                            {scope !== 'ALL' && (
                              <button
                                type="button"
                                onClick={() =>
                                  copyGroupToAllDepts('Întreținere & Adiționale', {
                                    volvoServiceEurMonth: cfg.volvoServiceEurMonth,
                                    tiresEurMonth: cfg.tiresEurMonth,
                                    otherFixedEurMonth: cfg.otherFixedEurMonth,
                                  })
                                }
                                title="Aplică aceste costuri de întreținere pe toate departamentele"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                <span>Toate dept.</span>
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <NumberInputField
                            label="Service & Piese Volvo"
                            value={cfg.volvoServiceEurMonth}
                            onChange={(v) => updateCfg({ volvoServiceEurMonth: v })}
                            unit="€/lună"
                            step={20}
                          />
                          <NumberInputField
                            label="Anvelope"
                            value={cfg.tiresEurMonth}
                            onChange={(v) => updateCfg({ tiresEurMonth: v })}
                            unit="€/lună"
                            step={10}
                          />
                          <NumberInputField
                            label="Alte costuri adiționale"
                            value={cfg.otherFixedEurMonth}
                            onChange={(v) => updateCfg({ otherFixedEurMonth: v })}
                            unit="€/lună"
                            step={25}
                            hint="GPS, parcări, sediu"
                          />
                        </div>
                      </section>

                      {/* Group 6: Motorina, Taxe Drum, KM Goi & Marja */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            6. Motorină, Taxe Drum, Dislocare &amp; Marjă ({scope})
                          </h3>
                          {scope !== 'ALL' && (
                            <button
                              type="button"
                              onClick={() =>
                                copyGroupToAllDepts('Preț Motorină, AdBlue & Marjă', {
                                  dieselPriceNetEur: cfg.dieselPriceNetEur,
                                  adBluePerKmEur: cfg.adBluePerKmEur,
                                  targetMarginPct: cfg.targetMarginPct,
                                })
                              }
                              title="Copiază prețul motorinei, AdBlue și marja țintă pe toate departamentele"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 shrink-0"
                            >
                              <Copy className="h-2.5 w-2.5" />
                              <span>Motorină+Marjă toate</span>
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <NumberInputField
                            label="Motorină fără TVA"
                            value={cfg.dieselPriceNetEur}
                            onChange={(v) => updateCfg({ dieselPriceNetEur: v })}
                            unit="€/L"
                            step={0.02}
                          />
                          <NumberInputField
                            label="AdBlue"
                            value={cfg.adBluePerKmEur}
                            onChange={(v) => updateCfg({ adBluePerKmEur: v })}
                            unit="€/km"
                            step={0.005}
                          />
                          <NumberInputField
                            label="Taxe drum (TollRo/UE)"
                            value={cfg.tollPerKmEur}
                            onChange={(v) => updateCfg({ tollPerKmEur: v })}
                            unit="€/km"
                            step={0.01}
                          />
                          <NumberInputField
                            label="KM goi / dislocare"
                            value={cfg.emptyKmPct}
                            onChange={(v) => updateCfg({ emptyKmPct: v })}
                            unit="%"
                            step={1}
                            max={60}
                          />
                          <NumberInputField
                            label="Marjă profit țintă"
                            value={cfg.targetMarginPct}
                            onChange={(v) => updateCfg({ targetMarginPct: v })}
                            unit="%"
                            step={0.5}
                            max={50}
                          />
                        </div>
                      </section>
                    </>
                  )}
                </div>
              )}

              {/* Right: Visual Breakdown & Exact Table */}
              <div
                className={
                  hideCalculation
                    ? 'xl:col-span-12 grid grid-cols-1 xl:grid-cols-12 gap-4 items-start'
                    : 'xl:col-span-7 space-y-4'
                }
              >
                {/* Cost Breakdown Chart */}
                <section
                  data-pdf-block="true"
                  className={`${hideCalculation ? 'xl:col-span-5' : ''} rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)]`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 mb-3">
                    <div>
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        Structura Costului pe KM Parcurs — {scope === 'ALL' ? 'Toată Flota' : scope} ({periodLabel})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Total {fmtRo(result.costPerKmDriven, 2)} €/km parcurs ·{' '}
                        {Math.round(result.totalMonthlyFleet).toLocaleString('ro-RO')} €/lună
                      </p>
                    </div>
                  </div>

                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={result.categories}
                        layout="vertical"
                        margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                        <XAxis
                          type="number"
                          tick={{ fontSize: 11, fill: '#475569' }}
                          tickFormatter={(v: number) => `${fmtRo(v, 2)} €`}
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={185}
                          tick={{ fontSize: 11, fill: '#1e293b', fontWeight: 500 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(value: unknown) => {
                            const num = typeof value === 'number' ? value : Number(value);
                            return [
                              Number.isFinite(num) ? `${fmtRo(num, 3)} €/km` : '—',
                              'Cost / km',
                            ];
                          }}
                        />
                        <Bar dataKey="perKm" radius={[0, 4, 4, 0]} barSize={18}>
                          {result.categories.map((entry) => (
                            <Cell key={entry.key} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Detailed Cost Table */}
                <section
                  data-pdf-block="true"
                  className={`${hideCalculation ? 'xl:col-span-7' : ''} rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden`}
                >
                  <div className="border-b border-slate-100 px-4 py-3 flex items-center justify-between gap-2">
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                      Detaliere Costuri ({result.activeTrucks} camioane Volvo · {scope === 'ALL' ? 'Toată Flota' : scope} · {periodLabel})
                    </h3>
                    <span className="font-mono-num text-[11px] font-semibold text-slate-600">
                      100% = {Math.round(result.totalMonthlyFleet).toLocaleString('ro-RO')} €/lună
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-3.5 py-2 font-semibold">Categorie cost</th>
                          <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">€/km</th>
                          <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">€/cam./lună</th>
                          <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">Flotă €/lună</th>
                          <th className="px-3.5 py-2 font-semibold text-right whitespace-nowrap">%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {result.categories.map((cat) => (
                          <tr key={cat.key} className="hover:bg-slate-50/70">
                            <td className="px-3.5 py-2.5">
                              <div className="font-semibold text-slate-900">{cat.label}</div>
                              <div className="text-[11px] text-slate-500">{cat.detail}</div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap tabular-nums">
                              {fmtRo(cat.perKm, 3)} €
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                              {Math.round(cat.monthlyPerTruck).toLocaleString('ro-RO')} €
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                              {Math.round(cat.monthlyFleet).toLocaleString('ro-RO')} €
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono-num font-semibold text-slate-600 whitespace-nowrap tabular-nums">
                              {fmtRo(cat.sharePct, 1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-900 text-white font-mono-num">
                        <tr>
                          <td className="px-3.5 py-2.5 font-sans font-bold">
                            TOTAL COST OPERARE (fără km goi)
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold whitespace-nowrap tabular-nums">
                            {fmtRo(result.costPerKmDriven, 3)} €
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                            {Math.round(result.totalMonthlyFleet / Math.max(1, result.activeTrucks)).toLocaleString('ro-RO')} €
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                            {Math.round(result.totalMonthlyFleet).toLocaleString('ro-RO')} €
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                            100%
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </section>
              </div>
            </div>

            {/* Full Monthly Breakdown Section (Chart + Clickable Monthly Table) */}
            {monthlyBreakdown.rows.length > 0 && (
              <section
                data-pdf-block="true"
                className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
              >
                <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Evoluție Lunară — Costuri &amp; Tarif Minim / KM ({scope === 'ALL' ? 'Toată Flota' : scope})
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Calculat luna cu lună pe camioanele active, km reali, șoferii, consumul și costurile setate pentru {scope === 'ALL' ? 'departamente' : scope} · Apasă pe o lună pentru a o inspecta sus
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {monthlyBreakdown.minPriceMonth && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 font-mono-num text-[11px] text-emerald-900">
                        Cel mai mic tarif minim:{' '}
                        <span className="font-bold">
                          {monthlyBreakdown.minPriceMonth.shortLabel} ({fmtRo(monthlyBreakdown.minPriceMonth.recommendedPriceKm, 2)} €/km)
                        </span>
                      </div>
                    )}
                    {monthlyBreakdown.maxPriceMonth && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 font-mono-num text-[11px] text-amber-900">
                        Cel mai ridicat:{' '}
                        <span className="font-bold">
                          {monthlyBreakdown.maxPriceMonth.shortLabel} ({fmtRo(monthlyBreakdown.maxPriceMonth.recommendedPriceKm, 2)} €/km)
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Monthly Trend Chart */}
                <div className="p-4 border-b border-slate-100">
                  <div className="h-68 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={monthlyBreakdown.rows}
                        margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="shortLabel"
                          tick={{ fontSize: 11, fill: '#475569' }}
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: '#475569' }}
                          tickFormatter={(v: number) => `${fmtRo(v, 2)} €`}
                          axisLine={false}
                          tickLine={false}
                          domain={[0, 'auto']}
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const row = payload[0].payload as MonthlyCostRow;
                            return (
                              <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-lg space-y-1.5">
                                <div className="font-bold text-slate-900 border-b border-slate-100 pb-1 flex items-center justify-between gap-4">
                                  <span>{row.label}</span>
                                  <span className="font-mono-num text-[11px] font-normal text-slate-500">
                                    {row.trucks} cam. · {row.drivers} șof.
                                  </span>
                                </div>
                                <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono-num tabular-nums text-[11px]">
                                  <span className="text-slate-500 font-sans">Rulaj / camion:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {row.kmPerTruck.toLocaleString('ro-RO')} km
                                  </span>
                                  <span className="text-slate-500 font-sans">Consum Volvo/GITS:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {fmtRo(row.consumptionL100, 1)} L/100
                                  </span>
                                  <span className="text-slate-500 font-sans">Combustibil + Taxe:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {fmtRo(row.variablePerKm, 3)} €/km
                                  </span>
                                  <span className="text-slate-500 font-sans">Fixe + Salarii + Leasing:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {fmtRo(row.fixedAndStaffPerKm, 3)} €/km
                                  </span>
                                  <span className="text-slate-600 font-sans font-semibold">Cost total operare:</span>
                                  <span className="text-right font-bold text-slate-900">
                                    {fmtRo(row.costPerKmDriven, 3)} €/km
                                  </span>
                                  <span className="text-amber-700 font-sans font-semibold">Break-even (cu km goi):</span>
                                  <span className="text-right font-bold text-amber-700">
                                    {fmtRo(row.breakEvenBilledKm, 3)} €/km
                                  </span>
                                  <span className="text-emerald-800 font-sans font-bold">Tarif minim recomandat:</span>
                                  <span className="text-right font-bold text-emerald-700">
                                    {fmtRo(row.recommendedPriceKm, 2)} €/km
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                        <Bar
                          dataKey="variablePerKm"
                          name="Combustibil + Taxe drum (€/km)"
                          stackId="cost"
                          fill="#334155"
                          barSize={24}
                          radius={[0, 0, 0, 0]}
                        />
                        <Bar
                          dataKey="fixedAndStaffPerKm"
                          name="Fixe + Salarii + Leasing (€/km)"
                          stackId="cost"
                          fill="#6366f1"
                          barSize={24}
                          radius={[4, 4, 0, 0]}
                        />
                        <Line
                          type="monotone"
                          dataKey="breakEvenBilledKm"
                          name="Break-Even (€/km facturat)"
                          stroke="#d97706"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          dot={{ r: 3, fill: '#d97706' }}
                        />
                        <Line
                          type="monotone"
                          dataKey="recommendedPriceKm"
                          name="Tarif Minim Recomandat (€/km)"
                          stroke="#047857"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: '#047857', strokeWidth: 1.5, stroke: '#ffffff' }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Monthly Breakdown Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Lună</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Cam. / Șof.</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">KM Flotă</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">KM / Cam.</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Consum</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Combustibil</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Fixe+Salarii</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Cost / KM</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Cheltuieli Flotă</th>
                        <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Break-Even</th>
                        <th className="px-3.5 py-2.5 font-semibold text-right whitespace-nowrap text-emerald-800">
                          Tarif Minim
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthlyBreakdown.rows.map((row) => (
                        <tr
                          key={row.monthKey}
                          onClick={() => handleToggleSingleMonth(row.monthKey)}
                          className={`cursor-pointer transition-colors ${
                            row.isSelected
                              ? 'bg-emerald-50/70 hover:bg-emerald-50'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="px-3.5 py-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-semibold ${
                                  row.isSelected ? 'text-emerald-900' : 'text-slate-900'
                                }`}
                              >
                                {row.label}
                              </span>
                              {row.hasCustomOverride && (
                                <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                  editat
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {row.trucks} / {row.drivers}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {row.totalKm.toLocaleString('ro-RO')}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num font-medium text-slate-800 whitespace-nowrap tabular-nums">
                            {row.kmPerTruck.toLocaleString('ro-RO')}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {fmtRo(row.consumptionL100, 1)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {fmtRo(row.fuelPerKm, 3)} €
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {fmtRo(row.fixedAndStaffPerKm, 3)} €
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap tabular-nums">
                            {fmtRo(row.costPerKmDriven, 3)} €
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {Math.round(row.totalMonthlyFleet).toLocaleString('ro-RO')} €
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono-num font-semibold text-amber-700 whitespace-nowrap tabular-nums">
                            {fmtRo(row.breakEvenBilledKm, 2)} €
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap tabular-nums bg-emerald-50/30">
                            {fmtRo(row.recommendedPriceKm, 2)} €/km
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-900 text-white font-mono-num">
                      <tr>
                        <td className="px-3.5 py-2.5 font-sans font-bold whitespace-nowrap">
                          TOTAL / MEDIE ({monthlyBreakdown.rows.length} luni)
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {result.activeTrucks} / {result.activeDrivers}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {monthlyBreakdown.totalPeriodKm.toLocaleString('ro-RO')}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {result.kmPerTruck.toLocaleString('ro-RO')}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {fmtRo(result.avgConsumptionL100, 1)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">—</td>
                        <td className="px-2.5 py-2.5 text-right text-slate-300">—</td>
                        <td className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgCostKm, 3)} €
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {Math.round(monthlyBreakdown.totalPeriodCostEur).toLocaleString('ro-RO')} €
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-bold text-amber-300 whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgBreakEvenKm, 2)} €
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-emerald-300 whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgRecommendedKm, 2)} €/km
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
            )}
          </div>
    </div>
  );
};

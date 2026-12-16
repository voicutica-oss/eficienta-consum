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
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Fuel,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  AnalizaDeptRow,
  AppStorageState,
  ComputedVolvoRow,
  CostCalculatorConfig,
  ExcludedDriverMap,
  FleetTruckMeta,
  LiquidatedDriverMap,
  MonthlyFinancialEntry,
  MonthlyFinancialMap,
  MonthlyFuelPriceEntry,
  MonthlyFuelPriceMap,
  MonthlyTrendPoint,
} from '../types/fleet';
import {
  buildVolvoDeptWeightIndex,
  computeMonthlyConsumptionTrend,
  filterGitsRecordsByMonths,
  fmtRo,
  getDeptShareFromWeights,
  getEffectiveTripMonthKey,
  isNonOperationalDept,
  norm,
  normalizeDeptName,
  plate,
  resolveGitsTripDept,
  resolveVolvoRowDeptWeights,
  swap,
  toggleMonthSelection,
} from '../utils/fleetEngine';
import { sanitizeMonthlyFinancials, sanitizeMonthlyFuelPrices } from '../utils/fuelPrices';
import { exportSingleElementToPdf } from '../utils/pdfExport';
import { MonthMultiSelect } from './MonthMultiSelect';

interface CostCalculatorViewProps {
  analizaRows: AnalizaDeptRow[];
  monthlyTrend: MonthlyTrendPoint[];
  fullState: AppStorageState;
  tonnageCoeff: number;
  comunitateMinDays: number;
  disableComunitateDurationRule?: boolean;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers?: ExcludedDriverMap;
  volvoRows: ComputedVolvoRow[];
  availableMonths: { key: string; label: string }[];
  selectedMonths: string[];
  onChangeMonths: (months: string[]) => void;
  include2025: boolean;
  onToggleInclude2025: (next: boolean) => void;
  departments: string[];
  monthlyFuelPrices?: MonthlyFuelPriceMap;
  onUpdateMonthlyFuelPrices?: (
    updater: (prev: MonthlyFuelPriceMap) => MonthlyFuelPriceMap
  ) => void;
  monthlyFinancials?: MonthlyFinancialMap;
  onUpdateMonthlyFinancials?: (
    updater: (prev: MonthlyFinancialMap) => MonthlyFinancialMap
  ) => void;
  onExportBackup?: () => Promise<void> | void;
  isDemoMode?: boolean;
  backupRestoreVersion?: number;
}

type SegmentScope = 'ALL' | string;
type KmSourceMode = 'standard' | 'live';

const STORAGE_KEY = 'cf_cost_calculator_by_dept_v2';
const MANUAL_FLEET_STORAGE_KEY = 'cf_cost_manual_fleet_v2';
const MANUAL_LEASING_STORAGE_KEY = 'cf_cost_manual_leasing_v1';
const AGGREGATE_ALL_STORAGE_KEY = 'cf_cost_aggregate_all_depts_v1';
const HIDE_CALC_STORAGE_KEY = 'cf_cost_hide_editors_v1';
const KM_MODE_STORAGE_KEY = 'cf_cost_km_mode_v2';
const CORE_FINANCIAL_DEPTS = [
  'EXTERN',
  'COMUNITATE',
  'INTERN',
  'CASA DE EXPEDITIE INTERN',
  'CASA DE EXPEDITIE EXTERN',
] as const;

interface SegmentLiveTelemetry {
  activeTrucks: number;
  activeDrivers: number;
  avgKmPerTruckMonth: number;
  avgConsumptionL100: number;
  hasLiveFleetData: boolean;
  hasVolvoKmData: boolean;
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

function isExcludedCostTruck(fl?: FleetTruckMeta | null): boolean {
  if (!fl) return false;
  if (fl.vanduta || fl.exclusDinCalcul) return true;
  return Boolean(fl.d && isExcludedCostDept(fl.d));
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
    avgKmPerTruckMonth: live.hasLiveFleetData
      ? live.avgKmPerTruckMonth
      : getDefaultKmForDept(scope),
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
    cascoProgressive: false,
    cascoDropPctPerYear: 10,
    cascoMinPct: 30,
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
    return raw === 'standard' ? 'standard' : 'live';
  } catch {
    return 'live';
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

interface EffectiveCascoStats {
  effectiveCascoEurYear: number;
  factor: number;
  avgFactorPct: number;
  avgAge: number;
  knownYearCount: number;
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
  adBluePerKmEur: number;
  effectiveTollEurKm: number;
  effectiveCascoEurYear: number;
  avgConsumptionL100: number;
  emptyKmPct: number;
  targetMarginPct: number;
  leasingPct: number;
  dieselMonthlyFleet: number;
  adBlueMonthlyFleet: number;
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

function buildCategoriesFromTotals(params: {
  trucks: number;
  drivers: number;
  totalKmFleet: number;
  avgConsumptionL100: number;
  effectiveDieselEurL: number;
  adBluePerKmEur: number;
  effectiveTollEurKm: number;
  leasingPct: number;
  leasedTrucks: number;
  leasingPerUnitMonth: number;
  driverCostPerDriverMonth: number;
  driverSalaryAvg: number;
  driverDiurnaAvg: number;
  volvoServiceAvg: number;
  tiresAvg: number;
  insPerTruckMonth: number;
  tesaMonthlyFleet: number;
  otherPerTruckMonth: number;
  fuelMonthlyFleet: number;
  dieselMonthlyFleet: number;
  adBlueMonthlyFleet: number;
  driversMonthlyFleet: number;
  tollMonthlyFleet: number;
  leasingMonthlyFleet: number;
  maintMonthlyFleet: number;
  insMonthlyFleet: number;
  otherMonthlyFleet: number;
  totalMonthlyFleet: number;
  deptCountLabel?: string;
}): CostCategoryBreakdown[] {
  const {
    trucks,
    drivers,
    totalKmFleet,
    avgConsumptionL100,
    effectiveDieselEurL,
    adBluePerKmEur,
    effectiveTollEurKm,
    leasingPct,
    leasedTrucks,
    leasingPerUnitMonth,
    driverSalaryAvg,
    driverDiurnaAvg,
    volvoServiceAvg,
    tiresAvg,
    insPerTruckMonth,
    tesaMonthlyFleet,
    otherPerTruckMonth,
    fuelMonthlyFleet,
    dieselMonthlyFleet,
    adBlueMonthlyFleet,
    driversMonthlyFleet,
    tollMonthlyFleet,
    leasingMonthlyFleet,
    maintMonthlyFleet,
    insMonthlyFleet,
    otherMonthlyFleet,
    totalMonthlyFleet,
    deptCountLabel,
  } = params;

  const dieselPerTruck = Math.round(dieselMonthlyFleet / Math.max(1, trucks));
  const adBluePerTruck = Math.round(adBlueMonthlyFleet / Math.max(1, trucks));

  const rawCategories = [
    {
      key: 'fuel',
      label: 'Motorină & AdBlue',
      detail: `${fmtRo(avgConsumptionL100, 1)} L/100 · ${fmtRo(effectiveDieselEurL, 2)} €/L (${dieselPerTruck.toLocaleString('ro-RO')}€) + AdBlue ${fmtRo(adBluePerKmEur, 3)} €/km (${adBluePerTruck.toLocaleString('ro-RO')}€)`,
      color: '#0f172a',
      monthlyFleet: fuelMonthlyFleet,
    },
    {
      key: 'drivers',
      label: 'Salarii & Diurnă',
      detail: deptCountLabel
        ? `${drivers} șoferi (${deptCountLabel})`
        : `${drivers} șoferi (${fmtRo(driverSalaryAvg, 0)} + ${fmtRo(driverDiurnaAvg, 0)} €)`,
      color: '#0284c7',
      monthlyFleet: driversMonthlyFleet,
    },
    {
      key: 'toll',
      label: 'Taxe de Drum',
      detail: `${fmtRo(effectiveTollEurKm, 2)} €/km parcurs`,
      color: '#ea580c',
      monthlyFleet: tollMonthlyFleet,
    },
    {
      key: 'leasing',
      label: `Leasing (${fmtRo(leasingPct, 0)}%)`,
      detail: deptCountLabel
        ? `${fmtRo(leasedTrucks, 1)} / ${trucks} cam. în leasing`
        : `${fmtRo(leasedTrucks, 1)} ansambluri × ${fmtRo(leasingPerUnitMonth, 0)} €`,
      color: '#6366f1',
      monthlyFleet: leasingMonthlyFleet,
    },
    {
      key: 'maint',
      label: 'Service & Anvelope',
      detail: deptCountLabel
        ? `${Math.round(maintMonthlyFleet / Math.max(1, trucks)).toLocaleString('ro-RO')} €/lună/cam.`
        : `Service ${fmtRo(volvoServiceAvg, 0)} € + Anvelope ${fmtRo(tiresAvg, 0)} €`,
      color: '#d97706',
      monthlyFleet: maintMonthlyFleet,
    },
    {
      key: 'ins',
      label: 'Asigurări (RCA+CASCO+CMR)',
      detail: `${fmtRo(insPerTruckMonth, 0)} €/lună/cam.`,
      color: '#059669',
      monthlyFleet: insMonthlyFleet,
    },
    {
      key: 'tesa',
      label: 'TESA & Adiționale',
      detail: `TESA ${Math.round(tesaMonthlyFleet).toLocaleString('ro-RO')} € + ${fmtRo(otherPerTruckMonth, 0)} €/cam.`,
      color: '#64748b',
      monthlyFleet: tesaMonthlyFleet + otherMonthlyFleet,
    },
  ];

  return rawCategories.map((cat) => ({
    ...cat,
    monthlyPerTruck: cat.monthlyFleet / Math.max(1, trucks),
    perKm: totalKmFleet > 0 ? cat.monthlyFleet / totalKmFleet : 0,
    sharePct: totalMonthlyFleet > 0 ? (cat.monthlyFleet / totalMonthlyFleet) * 100 : 0,
  }));
}

function computeCostBreakdown(
  cfg: CostCalculatorConfig,
  effectiveCascoEurYearOverride?: number
): CostCalculationResult {
  const trucks = Math.max(1, cfg.activeTrucks);
  const drivers = Math.max(0, cfg.activeDrivers);
  const kmPerTruck = Math.max(100, cfg.avgKmPerTruckMonth);
  const totalKmFleet = trucks * kmPerTruck;
  const leasingPct = Math.max(0, Math.min(100, cfg.leasingPct));
  const leasedTrucks = trucks * (leasingPct / 100);

  const extraDiesel =
    (cfg.includeFeb2027Excise ? 0.14 : 0) + (cfg.include2028Ets2 ? 0.15 : 0);
  const effectiveDieselEurL = Math.max(0, cfg.dieselPriceNetEur + extraDiesel);
  const adBluePerKmEur = Math.max(0, cfg.adBluePerKmEur);
  const effectiveTollEurKm = Math.max(
    0,
    cfg.tollPerKmEur + (cfg.includeFeb2027Excise ? 0.02 : 0)
  );
  const effectiveCascoEurYear = Math.max(
    0,
    effectiveCascoEurYearOverride ?? cfg.cascoEurYear
  );

  const dieselMonthlyFleet =
    (Math.max(0, cfg.avgConsumptionL100) / 100) * effectiveDieselEurL * totalKmFleet;
  const adBlueMonthlyFleet = adBluePerKmEur * totalKmFleet;
  const fuelMonthlyFleet = dieselMonthlyFleet + adBlueMonthlyFleet;
  const tollMonthlyFleet = effectiveTollEurKm * totalKmFleet;
  const driversMonthlyFleet =
    drivers * (Math.max(0, cfg.driverSalaryEurMonth) + Math.max(0, cfg.driverDiurnaEurMonth));
  const leasingMonthlyFleet =
    leasedTrucks *
    (Math.max(0, cfg.leasingTractorEurMonth) + Math.max(0, cfg.leasingTrailerEurMonth));
  const insMonthlyFleet =
    trucks *
    ((Math.max(0, cfg.rcaEurYear) +
      effectiveCascoEurYear +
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

  const categories = buildCategoriesFromTotals({
    trucks,
    drivers,
    totalKmFleet,
    avgConsumptionL100: cfg.avgConsumptionL100,
    effectiveDieselEurL,
    adBluePerKmEur,
    effectiveTollEurKm,
    leasingPct,
    leasedTrucks,
    leasingPerUnitMonth: cfg.leasingTractorEurMonth + cfg.leasingTrailerEurMonth,
    driverCostPerDriverMonth: cfg.driverSalaryEurMonth + cfg.driverDiurnaEurMonth,
    driverSalaryAvg: cfg.driverSalaryEurMonth,
    driverDiurnaAvg: cfg.driverDiurnaEurMonth,
    volvoServiceAvg: cfg.volvoServiceEurMonth,
    tiresAvg: cfg.tiresEurMonth,
    insPerTruckMonth: (cfg.rcaEurYear + effectiveCascoEurYear + cfg.cmrEurYear) / 12,
    tesaMonthlyFleet,
    otherPerTruckMonth: cfg.otherFixedEurMonth,
    fuelMonthlyFleet,
    dieselMonthlyFleet,
    adBlueMonthlyFleet,
    driversMonthlyFleet,
    tollMonthlyFleet,
    leasingMonthlyFleet,
    maintMonthlyFleet,
    insMonthlyFleet,
    otherMonthlyFleet,
    totalMonthlyFleet,
  });

  return {
    activeTrucks: trucks,
    activeDrivers: drivers,
    kmPerTruck,
    totalKmFleet,
    leasedTrucks,
    effectiveDieselEurL,
    adBluePerKmEur,
    effectiveTollEurKm,
    effectiveCascoEurYear,
    avgConsumptionL100: cfg.avgConsumptionL100,
    emptyKmPct,
    targetMarginPct,
    leasingPct,
    dieselMonthlyFleet,
    adBlueMonthlyFleet,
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
        hasVolvoKmData: false,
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

  const dieselMonthlyFleet = items.reduce((acc, x) => acc + x.res.dieselMonthlyFleet, 0);
  const adBlueMonthlyFleet = items.reduce((acc, x) => acc + x.res.adBlueMonthlyFleet, 0);
  const fuelMonthlyFleet = dieselMonthlyFleet + adBlueMonthlyFleet;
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
  const adBluePerKmEur = adBlueMonthlyFleet / totalKmFleet;
  const effectiveTollEurKm = tollMonthlyFleet / totalKmFleet;
  const effectiveCascoEurYear =
    items.reduce((acc, x) => acc + x.res.effectiveCascoEurYear * x.res.activeTrucks, 0) /
    activeTrucks;
  const avgConsumptionL100 =
    items.reduce((acc, x) => acc + x.res.avgConsumptionL100 * x.res.totalKmFleet, 0) /
    totalKmFleet;

  const categories = buildCategoriesFromTotals({
    trucks: activeTrucks,
    drivers: activeDrivers,
    totalKmFleet,
    avgConsumptionL100,
    effectiveDieselEurL,
    adBluePerKmEur,
    effectiveTollEurKm,
    leasingPct,
    leasedTrucks,
    leasingPerUnitMonth: leasedTrucks > 0 ? leasingMonthlyFleet / leasedTrucks : 0,
    driverCostPerDriverMonth: activeDrivers > 0 ? driversMonthlyFleet / activeDrivers : 0,
    driverSalaryAvg: 0,
    driverDiurnaAvg: 0,
    volvoServiceAvg: 0,
    tiresAvg: 0,
    insPerTruckMonth: insMonthlyFleet / activeTrucks,
    tesaMonthlyFleet,
    otherPerTruckMonth: otherMonthlyFleet / activeTrucks,
    fuelMonthlyFleet,
    dieselMonthlyFleet,
    adBlueMonthlyFleet,
    driversMonthlyFleet,
    tollMonthlyFleet,
    leasingMonthlyFleet,
    maintMonthlyFleet,
    insMonthlyFleet,
    otherMonthlyFleet,
    totalMonthlyFleet,
    deptCountLabel: `${items.length} dept.`,
  });

  return {
    activeTrucks,
    activeDrivers,
    kmPerTruck,
    totalKmFleet,
    leasedTrucks,
    effectiveDieselEurL,
    adBluePerKmEur,
    effectiveTollEurKm,
    effectiveCascoEurYear,
    avgConsumptionL100,
    emptyKmPct,
    targetMarginPct,
    leasingPct,
    dieselMonthlyFleet,
    adBlueMonthlyFleet,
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
    const vKm = m.volvoKm ?? 0;
    if (vKm > 0) return vKm;
    return m.totalKm;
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

    const volvoMonths = used.filter((m) => (m.volvoKm ?? 0) > 0);
    const hasVolvoKmData = volvoMonths.length > 0;
    let avgKmPerTruck = fallbackKm;
    if (hasVolvoKmData) {
      let totalVolvoKm = 0;
      let totalVolvoTruckMonths = 0;
      for (const m of volvoMonths) {
        totalVolvoKm += m.volvoKm ?? 0;
        totalVolvoTruckMonths += Math.max(
          0.25,
          m.volvoActiveTruckCount ?? m.activeTruckCount ?? m.truckCount ?? 1
        );
      }
      avgKmPerTruck = Math.max(
        500,
        Math.round(totalVolvoKm / Math.max(0.25, totalVolvoTruckMonths))
      );
    } else {
      const avgMonthlyKm =
        used.reduce((acc, m) => acc + resolvePointKm(m), 0) / used.length;
      avgKmPerTruck = Math.max(500, Math.round(avgMonthlyKm / Math.max(1, avgTrucks)));
    }

    let consNum = 0;
    let consDen = 0;
    for (const m of used) {
      const plin =
        m.volvoAvgPlin != null && m.volvoAvgPlin > 0
          ? m.volvoAvgPlin
          : m.avgPlin != null && m.avgPlin > 0
            ? m.avgPlin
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
        : rowMatch[0]?.consumPlinVolvo
          ? Math.round(rowMatch[0].consumPlinVolvo * 10) / 10
          : rowMatch[0]?.condusPlinGits
            ? Math.round(rowMatch[0].condusPlinGits * 10) / 10
            : fallbackCons;

    return {
      activeTrucks: avgTrucks,
      activeDrivers: avgDrivers,
      avgKmPerTruckMonth: avgKmPerTruck,
      avgConsumptionL100: avgCons,
      hasLiveFleetData: used.some((m) => resolvePointKm(m) > 0),
      hasVolvoKmData,
    };
  }

  return {
    activeTrucks: fallbackTrucks,
    activeDrivers: fallbackDrivers,
    avgKmPerTruckMonth: fallbackKm,
    avgConsumptionL100: fallbackCons,
    hasLiveFleetData: false,
    hasVolvoKmData: false,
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
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>('');

  const displayVal = focused
    ? draft
    : Number.isFinite(value)
      ? String(value)
      : '0';

  return (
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
          value={displayVal}
          onFocus={() => {
            setFocused(true);
            setDraft(Number.isFinite(value) ? String(value) : '0');
          }}
          onBlur={() => {
            setFocused(false);
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw === '' || raw === '-' || raw.endsWith('.')) return;
            const parsed = Number(raw);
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
};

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
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>('');

  const displayVal = focused
    ? draft
    : Number.isFinite(value)
      ? String(value)
      : '0';

  return (
    <input
      type="number"
      aria-label={ariaLabel}
      step={step}
      min={min}
      max={max}
      value={displayVal}
      onFocus={() => {
        setFocused(true);
        setDraft(Number.isFinite(value) ? String(value) : '0');
      }}
      onBlur={() => {
        setFocused(false);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw === '' || raw === '-' || raw.endsWith('.')) return;
        const parsed = Number(raw);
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
};

const RO_MONTHS_SHORT = [
  'Ian',
  'Feb',
  'Mar',
  'Apr',
  'Mai',
  'Iun',
  'Iul',
  'Aug',
  'Sep',
  'Oct',
  'Noi',
  'Dec',
];

const RO_MONTHS_LONG = [
  'Ianuarie',
  'Februarie',
  'Martie',
  'Aprilie',
  'Mai',
  'Iunie',
  'Iulie',
  'August',
  'Septembrie',
  'Octombrie',
  'Noiembrie',
  'Decembrie',
];

function formatMonthKeyShortRo(mk: string): string {
  const m = mk.match(/^(\d{4})-(\d{2})$/);
  if (!m) return mk;
  const idx = parseInt(m[2], 10) - 1;
  const label = RO_MONTHS_SHORT[idx] || m[2];
  return `${label} ${m[1].slice(2)}`;
}

function formatMonthKeyLongRo(mk: string): string {
  const m = mk.match(/^(\d{4})-(\d{2})$/);
  if (!m) return mk;
  const idx = parseInt(m[2], 10) - 1;
  const label = RO_MONTHS_LONG[idx] || m[2];
  return `${label} ${m[1]}`;
}

interface OptionalEuroInputProps {
  value: number | undefined;
  onChange: (val: number | undefined) => void;
  ariaLabel: string;
  accentClass?: string;
}

const OptionalEuroInput: React.FC<OptionalEuroInputProps> = ({
  value,
  onChange,
  ariaLabel,
  accentClass = 'focus:border-emerald-700',
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayVal = focused
    ? draft
    : value !== undefined && Number.isFinite(value)
      ? String(value)
      : '';

  return (
    <input
      type="number"
      aria-label={ariaLabel}
      step={100}
      min={0}
      placeholder="0"
      value={displayVal}
      onFocus={() => {
        setFocused(true);
        setDraft(value !== undefined && Number.isFinite(value) ? String(value) : '');
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '') {
          onChange(undefined);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') {
          onChange(undefined);
          return;
        }
        if (raw === '-' || raw.endsWith('.')) return;
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        onChange(Math.max(0, Math.round(parsed * 100) / 100));
      }}
      className={`w-28 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1 text-right font-mono-num text-xs font-semibold text-slate-900 placeholder:text-slate-300 tabular-nums focus:bg-white focus:outline-none ${accentClass}`}
    />
  );
};

interface MonthlyCostRow {
  monthKey: string;
  label: string;
  shortLabel: string;
  trucks: number;
  drivers: number;
  totalKm: number;
  kmPerTruck: number;
  consumptionL100: number;
  dieselPriceNetEur: number;
  adBluePerKmEur: number;
  dieselMonthlyFleet: number;
  adBlueMonthlyFleet: number;
  fuelMonthlyFleet: number;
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
  disableComunitateDurationRule = false,
  liquidatedDrivers,
  excludedDrivers,
  availableMonths,
  selectedMonths,
  onChangeMonths,
  include2025,
  onToggleInclude2025,
  departments,
  monthlyFuelPrices,
  onUpdateMonthlyFuelPrices,
  monthlyFinancials,
  onUpdateMonthlyFinancials,
  onExportBackup,
  isDemoMode = false,
  backupRestoreVersion = 0,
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
  const [demoFuelPrices, setDemoFuelPrices] = useState<MonthlyFuelPriceMap>({});
  const [demoFinancials, setDemoFinancials] = useState<MonthlyFinancialMap>({});
  const [selectedFinDepts, setSelectedFinDepts] = useState<string[]>(['ALL']);
  const [selectedFinMonths, setSelectedFinMonths] = useState<string[]>(['ALL']);
  const [showFinDeptBreakdown, setShowFinDeptBreakdown] = useState<boolean>(false);
  const [expandedFinMonths, setExpandedFinMonths] = useState<Record<string, boolean>>({});
  const [newFinancialMonthKey, setNewFinancialMonthKey] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [customAddedMonths, setCustomAddedMonths] = useState<string[]>([]);
  const [monthlyFuelApplyScope, setMonthlyFuelApplyScope] = useState<'ALL_DEPTS' | 'CURRENT_DEPT'>(
    'ALL_DEPTS'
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
  const migratedLegacyFuelRef = useRef(false);

  const effectiveMonthlyFuelPrices = useMemo<MonthlyFuelPriceMap>(
    () => sanitizeMonthlyFuelPrices(isDemoMode ? demoFuelPrices : monthlyFuelPrices),
    [isDemoMode, demoFuelPrices, monthlyFuelPrices]
  );

  const effectiveMonthlyFinancials = useMemo<MonthlyFinancialMap>(
    () => sanitizeMonthlyFinancials(isDemoMode ? demoFinancials : monthlyFinancials),
    [isDemoMode, demoFinancials, monthlyFinancials]
  );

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
      { state: fullState, comunitateMinDays, disableComunitateDurationRule }
    ).filter(
      (g) =>
        !isExcludedCostDept(
          resolveGitsTripDept(g, fullState, comunitateMinDays, disableComunitateDurationRule)
        )
    );

    const weightIndex = buildVolvoDeptWeightIndex(
      gitsAllPeriod,
      fullState,
      comunitateMinDays,
      disableComunitateDurationRule
    );
    const rawVolvoPool = fullState.volvo.filter(
      (v) => !v.monthKey || !v.monthKey.startsWith('2025-') || show2025Timeline
    );

    const volvoWithWeights = rawVolvoPool
      .map((v) => {
        const pKey = plate(v.c);
        const fl = pKey ? fullState.fleet[pKey] : undefined;
        if (isExcludedCostTruck(fl)) return null;
        const weights = resolveVolvoRowDeptWeights({ r: v }, weightIndex, fullState);
        const { dominantDept } = getDeptShareFromWeights(weights, 'ALL');
        if (isExcludedCostDept(dominantDept)) return null;
        return { v, weights };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Precompute total monthly Volvo KM per physical truck & driver across all departments
    // so multi-driver rows or split-dept trucks weight exact truck-month fractions (never > 1.0 total)
    const monthPlateTotalKm = new Map<string, number>();
    const monthDriverTotalKm = new Map<string, number>();
    for (const { v } of volvoWithWeights) {
      const mk = v.monthKey;
      const kmV = v.d ?? 0;
      if (!mk || kmV <= 0) continue;
      const pKey = plate(v.c);
      if (pKey) {
        const pk = `${mk}|${pKey}`;
        monthPlateTotalKm.set(pk, (monthPlateTotalKm.get(pk) || 0) + kmV);
      }
      const dKey = norm(swap(v.b));
      if (dKey) {
        const dk = `${mk}|${dKey}`;
        monthDriverTotalKm.set(dk, (monthDriverTotalKm.get(dk) || 0) + kmV);
      }
    }

    const out: Record<string, MonthlyTrendPoint[]> = {};
    const platesByScopeMonth: Record<string, Record<string, Set<string>>> = {};
    const fleetByScope: Record<string, Set<string>> = { ALL: new Set<string>() };

    for (const s of allScopesToCompute) {
      platesByScopeMonth[s] = {};
      if (!fleetByScope[s]) fleetByScope[s] = new Set<string>();
    }

    for (const [rawPl, fl] of Object.entries(fullState.fleet)) {
      if (!fl || isExcludedCostTruck(fl)) continue;
      const pKey = plate(rawPl);
      if (!pKey) continue;
      const dName = normalizeDeptName(fl.d);
      fleetByScope.ALL.add(pKey);
      if (dName && fleetByScope[dName]) {
        fleetByScope[dName].add(pKey);
      }
    }

    for (const s of allScopesToCompute) {
      const gitsScoped =
        s === 'ALL'
          ? gitsAllPeriod
          : gitsAllPeriod.filter(
              (g) =>
                resolveGitsTripDept(
                  g,
                  fullState,
                  comunitateMinDays,
                  disableComunitateDurationRule
                ) === s
            );

      const volvoScoped = [] as typeof rawVolvoPool;
      const deptPlateKmByMonth = new Map<string, Map<string, number>>();
      const deptDriverKmByMonth = new Map<string, Map<string, number>>();

      for (const { v, weights } of volvoWithWeights) {
        const share = s === 'ALL' ? 1 : getDeptShareFromWeights(weights, s).share;
        if (share <= 0) continue;

        const rowScaled =
          share >= 0.999
            ? v
            : {
                ...v,
                d: v.d != null ? v.d * share : v.d,
                litriVolvoAbs:
                  v.litriVolvoAbs != null ? v.litriVolvoAbs * share : v.litriVolvoAbs,
              };
        volvoScoped.push(rowScaled);

        if (v.monthKey && (v.d ?? 0) > 0) {
          const kmScaled = (v.d ?? 0) * share;
          const pKey = plate(v.c);
          if (pKey) {
            let pMap = deptPlateKmByMonth.get(v.monthKey);
            if (!pMap) {
              pMap = new Map<string, number>();
              deptPlateKmByMonth.set(v.monthKey, pMap);
            }
            pMap.set(pKey, (pMap.get(pKey) || 0) + kmScaled);
          }

          const dKey = norm(swap(v.b));
          if (
            dKey &&
            !liquidatedDrivers?.[dKey] &&
            !excludedDrivers?.[dKey] &&
            !(fullState.dept?.[dKey] && isExcludedCostDept(fullState.dept[dKey]))
          ) {
            let dMap = deptDriverKmByMonth.get(v.monthKey);
            if (!dMap) {
              dMap = new Map<string, number>();
              deptDriverKmByMonth.set(v.monthKey, dMap);
            }
            dMap.set(dKey, (dMap.get(dKey) || 0) + kmScaled);
          }
        }
      }

      const addActivePlate = (mk: string | null | undefined, rawPl: string) => {
        if (!mk) return;
        const pKey = plate(rawPl);
        if (!pKey) return;
        const fl = fullState.fleet[pKey];
        if (isExcludedCostTruck(fl)) return;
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
        disableComunitateDurationRule,
      })
        .filter((m) => Math.max(m.totalKm, m.volvoKm ?? 0) > 0)
        .map((m) => {
          const pMap = deptPlateKmByMonth.get(m.monthKey);
          let equivSum = 0;
          if (pMap && pMap.size > 0) {
            pMap.forEach((deptKm, pKey) => {
              const totalPKm = monthPlateTotalKm.get(`${m.monthKey}|${pKey}`) || 0;
              if (totalPKm > 0) {
                equivSum += Math.min(1, deptKm / totalPKm);
              }
            });
          }

          const dMap = deptDriverKmByMonth.get(m.monthKey);
          let driverEquivSum = 0;
          if (dMap && dMap.size > 0) {
            dMap.forEach((deptKm, dKey) => {
              const totalDKm = monthDriverTotalKm.get(`${m.monthKey}|${dKey}`) || 0;
              if (totalDKm > 0) {
                driverEquivSum += Math.min(1, deptKm / totalDKm);
              }
            });
          }

          return {
            ...m,
            volvoActiveTruckCount: equivSum > 0 ? equivSum : m.volvoActiveTruckCount,
            activeTruckCount:
              s !== 'ALL' && equivSum > 0
                ? Math.max(1, Math.round(equivSum))
                : m.activeTruckCount,
            activeDriverCount:
              s !== 'ALL' && driverEquivSum > 0
                ? Math.max(1, Math.round(driverEquivSum))
                : m.activeDriverCount,
          };
        });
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
    comunitateMinDays,
    disableComunitateDurationRule,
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

  const savedConfigsRef = useRef(savedConfigs);
  savedConfigsRef.current = savedConfigs;

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(savedConfigs));
      } catch {
        // Ignore storage quota errors
      }
    }, 250);
    return () => clearTimeout(t);
  }, [savedConfigs]);

  useEffect(() => {
    return () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(savedConfigsRef.current));
      } catch {
        // Ignore storage quota errors
      }
    };
  }, []);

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

  // Promote any legacy localStorage per-month Motorina / AdBlue prices into backup state once
  useEffect(() => {
    if (isDemoMode || migratedLegacyFuelRef.current || !onUpdateMonthlyFuelPrices) return;
    if (backupRestoreVersion > 0) {
      migratedLegacyFuelRef.current = true;
      return;
    }
    if (monthlyFuelPrices && Object.keys(monthlyFuelPrices).length > 0) {
      migratedLegacyFuelRef.current = true;
      return;
    }
    const entries: MonthlyFuelPriceMap = {};
    for (const [k, val] of Object.entries(savedConfigsRef.current)) {
      const m = k.match(/^(.+)::(\d{4}-\d{2})$/);
      if (!m || !val) continue;
      const targetScope = m[1];
      const mk = m[2];
      const def = getDefaultSegmentConfig(targetScope, {
        activeTrucks: 10,
        activeDrivers: 10,
        avgKmPerTruckMonth: getDefaultKmForDept(targetScope),
        avgConsumptionL100: 29.5,
        hasLiveFleetData: false,
        hasVolvoKmData: false,
      });
      const item: MonthlyFuelPriceEntry = {};
      if (
        typeof val.dieselPriceNetEur === 'number' &&
        Number.isFinite(val.dieselPriceNetEur) &&
        Math.abs(val.dieselPriceNetEur - def.dieselPriceNetEur) > 0.0001
      ) {
        item.dieselPriceNetEur = val.dieselPriceNetEur;
      }
      if (
        typeof val.adBluePerKmEur === 'number' &&
        Number.isFinite(val.adBluePerKmEur) &&
        Math.abs(val.adBluePerKmEur - def.adBluePerKmEur) > 0.00005
      ) {
        item.adBluePerKmEur = val.adBluePerKmEur;
      }
      if (item.dieselPriceNetEur !== undefined || item.adBluePerKmEur !== undefined) {
        entries[k] = item;
      }
      void mk;
    }
    migratedLegacyFuelRef.current = true;
    if (Object.keys(entries).length > 0) {
      onUpdateMonthlyFuelPrices((prev) => ({ ...entries, ...prev }));
    }
  }, [isDemoMode, backupRestoreVersion, monthlyFuelPrices, onUpdateMonthlyFuelPrices]);

  // After restoring a backup, clear stale legacy month-level fuel fields in localStorage so restored backup wins
  useEffect(() => {
    if (backupRestoreVersion <= 0) return;
    setSavedConfigs((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const k of Object.keys(next)) {
        if (!/::\d{4}-\d{2}$/.test(k)) continue;
        const copy = { ...next[k] } as Partial<CostCalculatorConfig>;
        if ('dieselPriceNetEur' in copy || 'adBluePerKmEur' in copy) {
          delete copy.dieselPriceNetEur;
          delete copy.adBluePerKmEur;
          next[k] = copy as CostCalculatorConfig;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [backupRestoreVersion]);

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
        if (isExcludedCostTruck(fl)) return;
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

  const resolveMonthlyFuelPair = (
    s: SegmentScope,
    mk: string,
    fallbackDiesel: number,
    fallbackAdBlue: number
  ): { dieselPriceNetEur: number; adBluePerKmEur: number; hasCustomFuel: boolean } => {
    const deptEntry = effectiveMonthlyFuelPrices[`${s}::${mk}`];
    const globalEntry = effectiveMonthlyFuelPrices[mk];
    const legacyPeriod = savedConfigs[`${s}::${mk}`];
    const dieselPriceNetEur =
      deptEntry?.dieselPriceNetEur ??
      globalEntry?.dieselPriceNetEur ??
      legacyPeriod?.dieselPriceNetEur ??
      fallbackDiesel;
    const adBluePerKmEur =
      deptEntry?.adBluePerKmEur ??
      globalEntry?.adBluePerKmEur ??
      legacyPeriod?.adBluePerKmEur ??
      fallbackAdBlue;
    const hasCustomFuel = Boolean(
      deptEntry?.dieselPriceNetEur !== undefined ||
        deptEntry?.adBluePerKmEur !== undefined ||
        globalEntry?.dieselPriceNetEur !== undefined ||
        globalEntry?.adBluePerKmEur !== undefined
    );
    return { dieselPriceNetEur, adBluePerKmEur, hasCustomFuel };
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

    if (/^\d{4}-\d{2}$/.test(periodKey)) {
      const resolved = resolveMonthlyFuelPair(
        s,
        periodKey,
        merged.dieselPriceNetEur,
        merged.adBluePerKmEur
      );
      merged.dieselPriceNetEur = resolved.dieselPriceNetEur;
      merged.adBluePerKmEur = resolved.adBluePerKmEur;
    } else {
      const monthPool =
        periodMonthKeys && periodMonthKeys.length > 0
          ? periodMonthKeys
          : (allMonthsTrendByScope[s] || allMonthsTrendByScope.ALL || []).map((m) => m.monthKey);
      if (monthPool.length > 0) {
        let dSum = 0;
        let aSum = 0;
        for (const mk of monthPool) {
          const resolved = resolveMonthlyFuelPair(
            s,
            mk,
            merged.dieselPriceNetEur,
            merged.adBluePerKmEur
          );
          dSum += resolved.dieselPriceNetEur;
          aSum += resolved.adBluePerKmEur;
        }
        merged.dieselPriceNetEur = Math.round((dSum / monthPool.length) * 1000) / 1000;
        merged.adBluePerKmEur = Math.round((aSum / monthPool.length) * 10000) / 10000;
      }
    }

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

  const computeEffectiveCascoStats = (
    targetScope: SegmentScope,
    monthKeys: string[] | null,
    targetCfg: Pick<
      CostCalculatorConfig,
      'cascoEurYear' | 'cascoProgressive' | 'cascoDropPctPerYear' | 'cascoMinPct' | 'leasingYears'
    >
  ): EffectiveCascoStats => {
    const baseCasco = Math.max(0, targetCfg.cascoEurYear);
    if (!targetCfg.cascoProgressive) {
      return {
        effectiveCascoEurYear: baseCasco,
        factor: 1,
        avgFactorPct: 100,
        avgAge: 0,
        knownYearCount: 0,
      };
    }

    const dropPct = Math.max(0, Math.min(50, targetCfg.cascoDropPctPerYear ?? 10));
    const minPct = Math.max(0, Math.min(100, targetCfg.cascoMinPct ?? 30));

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

    const scopeMap = activePlatesByScopeAndMonth[targetScope] || {};
    const plates = new Set<string>();
    if (monthKeys && monthKeys.length > 0) {
      for (const mk of monthKeys) {
        const set = scopeMap[mk];
        if (set) set.forEach((p) => plates.add(p));
      }
    } else {
      for (const set of Object.values(scopeMap)) {
        set.forEach((p) => plates.add(p));
      }
    }

    const evalPlates = (set: Set<string>) => {
      let factorSum = 0;
      let ageSum = 0;
      let known = 0;
      set.forEach((pl) => {
        const fl = fullState.fleet[pl];
        if (isExcludedCostTruck(fl)) return;
        if (fl?.y != null && Number.isFinite(fl.y) && fl.y > 1990) {
          const age = Math.max(0, refYear - fl.y);
          const f = Math.max(minPct / 100, 1 - age * (dropPct / 100));
          factorSum += f;
          ageSum += age;
          known += 1;
        }
      });
      return { factorSum, ageSum, known };
    };

    let stats = evalPlates(plates);
    if (stats.known === 0) {
      stats = evalPlates(fleetPlatesByScope[targetScope] || new Set<string>());
    }

    const fallbackAge = Math.max(1, (targetCfg.leasingYears ?? 5) / 2);
    const factor =
      stats.known > 0
        ? stats.factorSum / stats.known
        : Math.max(minPct / 100, 1 - fallbackAge * (dropPct / 100));
    const avgAge = stats.known > 0 ? stats.ageSum / stats.known : fallbackAge;

    return {
      effectiveCascoEurYear: baseCasco * factor,
      factor,
      avgFactorPct: Math.round(factor * 1000) / 10,
      avgAge: Math.round(avgAge * 10) / 10,
      knownYearCount: stats.known,
    };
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
        kmMode === 'live'
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      savedConfigs,
      effectiveMonthlyFuelPrices,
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

  const currentCascoStats = useMemo(
    () =>
      computeEffectiveCascoStats(
        scope,
        isAllPeriod ? null : selectedMonths,
        cfg
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      scope,
      isAllPeriod,
      selectedMonths,
      cfg.cascoEurYear,
      cfg.cascoProgressive,
      cfg.cascoDropPctPerYear,
      cfg.cascoMinPct,
      cfg.leasingYears,
      activePlatesByScopeAndMonth,
      fullState.fleet,
    ]
  );

  const isAggregatedAllView = scope === 'ALL' && aggregateAllFromDepts;
  const isCurrentPeriodManualFleet = Boolean(manualFleetMap[periodStorageKey]);
  const isCurrentPeriodManualLeasing = Boolean(manualLeasingMap[periodStorageKey]);
  const hasCurrentPeriodCustomCost =
    selectedPeriodKey !== 'ALL' && Boolean(savedConfigs[periodStorageKey]);

  const updateMonthlyFuelPrice = (
    monthKey: string,
    patch: Partial<MonthlyFuelPriceEntry>,
    targetMode: 'GLOBAL_ALL' | SegmentScope
  ) => {
    const applyMapUpdate = (prev: MonthlyFuelPriceMap): MonthlyFuelPriceMap => {
      const next: MonthlyFuelPriceMap = { ...prev };
      if (targetMode === 'GLOBAL_ALL' || targetMode === 'ALL') {
        const cur = { ...(next[monthKey] || {}) };
        if (patch.dieselPriceNetEur !== undefined) {
          cur.dieselPriceNetEur = Math.max(0, Math.round(patch.dieselPriceNetEur * 1000) / 1000);
        }
        if (patch.adBluePerKmEur !== undefined) {
          cur.adBluePerKmEur = Math.max(0, Math.round(patch.adBluePerKmEur * 10000) / 10000);
        }
        next[monthKey] = cur;
        for (const k of Object.keys(next)) {
          if (k.endsWith(`::${monthKey}`)) {
            const entry = { ...next[k] };
            if (patch.dieselPriceNetEur !== undefined) delete entry.dieselPriceNetEur;
            if (patch.adBluePerKmEur !== undefined) delete entry.adBluePerKmEur;
            if (entry.dieselPriceNetEur === undefined && entry.adBluePerKmEur === undefined) {
              delete next[k];
            } else {
              next[k] = entry;
            }
          }
        }
      } else {
        const scopedKey = `${targetMode}::${monthKey}`;
        const cur = { ...(next[scopedKey] || {}) };
        if (patch.dieselPriceNetEur !== undefined) {
          cur.dieselPriceNetEur = Math.max(0, Math.round(patch.dieselPriceNetEur * 1000) / 1000);
        }
        if (patch.adBluePerKmEur !== undefined) {
          cur.adBluePerKmEur = Math.max(0, Math.round(patch.adBluePerKmEur * 10000) / 10000);
        }
        next[scopedKey] = cur;
      }
      return sanitizeMonthlyFuelPrices(next);
    };

    if (isDemoMode || !onUpdateMonthlyFuelPrices) {
      setDemoFuelPrices((prev) => applyMapUpdate(prev));
    } else {
      onUpdateMonthlyFuelPrices(applyMapUpdate);
    }

    setSavedConfigs((prev) => {
      let changed = false;
      const next = { ...prev };
      const keysToClean =
        targetMode === 'GLOBAL_ALL' || targetMode === 'ALL'
          ? Object.keys(next).filter((k) => k === monthKey || k.endsWith(`::${monthKey}`))
          : [`${targetMode}::${monthKey}`];
      for (const k of keysToClean) {
        const entry = next[k];
        if (!entry) continue;
        const copy = { ...entry } as Partial<CostCalculatorConfig>;
        let entryChanged = false;
        if (patch.dieselPriceNetEur !== undefined && 'dieselPriceNetEur' in copy) {
          delete copy.dieselPriceNetEur;
          entryChanged = true;
        }
        if (patch.adBluePerKmEur !== undefined && 'adBluePerKmEur' in copy) {
          delete copy.adBluePerKmEur;
          entryChanged = true;
        }
        if (entryChanged) {
          next[k] = copy as CostCalculatorConfig;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const resetMonthlyFuelPrice = (monthKey: string, targetMode: 'GLOBAL_ALL' | SegmentScope) => {
    const applyClear = (prev: MonthlyFuelPriceMap): MonthlyFuelPriceMap => {
      const next: MonthlyFuelPriceMap = { ...prev };
      if (targetMode === 'GLOBAL_ALL' || targetMode === 'ALL') {
        delete next[monthKey];
        for (const k of Object.keys(next)) {
          if (k.endsWith(`::${monthKey}`)) {
            delete next[k];
          }
        }
      } else {
        delete next[`${targetMode}::${monthKey}`];
      }
      return next;
    };
    if (isDemoMode || !onUpdateMonthlyFuelPrices) {
      setDemoFuelPrices((prev) => applyClear(prev));
    } else {
      onUpdateMonthlyFuelPrices(applyClear);
    }
  };

  const updateDeptCfg = (
    targetScope: SegmentScope,
    patch: Partial<CostCalculatorConfig>,
    isFleetFieldEdit = false,
    isLeasingFieldEdit = false,
    overridePeriodKey: string = selectedPeriodKey
  ) => {
    const isSingleMonthOverride = /^\d{4}-\d{2}$/.test(overridePeriodKey);
    const hasFuelPatch =
      patch.dieselPriceNetEur !== undefined || patch.adBluePerKmEur !== undefined;
    if (isSingleMonthOverride && hasFuelPatch) {
      updateMonthlyFuelPrice(
        overridePeriodKey,
        {
          ...(patch.dieselPriceNetEur !== undefined
            ? { dieselPriceNetEur: patch.dieselPriceNetEur }
            : {}),
          ...(patch.adBluePerKmEur !== undefined
            ? { adBluePerKmEur: patch.adBluePerKmEur }
            : {}),
        },
        targetScope === 'ALL' ? 'GLOBAL_ALL' : targetScope
      );
      const restPatch = { ...patch };
      delete restPatch.dieselPriceNetEur;
      delete restPatch.adBluePerKmEur;
      if (Object.keys(restPatch).length === 0) return;
      patch = restPatch;
    }

    const targetPeriodKey =
      overridePeriodKey === 'ALL' ? targetScope : `${targetScope}::${overridePeriodKey}`;
    const targetLive =
      overridePeriodKey === selectedPeriodKey
        ? liveByScope[targetScope] || currentLive
        : (() => {
            const pt = (allMonthsTrendByScope[targetScope] || []).find(
              (m) => m.monthKey === overridePeriodKey
            );
            return pt
              ? telemetryFromTrendPoints([pt], targetScope, analizaRows)
              : liveByScope[targetScope] || currentLive;
          })();
    const targetAnnual = annualLiveByScope[targetScope] || currentAnnualLive;
    const baseCfg = buildEffectiveConfig(
      targetScope,
      overridePeriodKey,
      targetLive,
      targetAnnual,
      kmMode === 'live',
      overridePeriodKey === 'ALL' ? null : overridePeriodKey.split(',')
    );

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
    if (
      /^\d{4}-\d{2}$/.test(selectedPeriodKey) &&
      (patch.dieselPriceNetEur !== undefined || patch.adBluePerKmEur !== undefined)
    ) {
      updateMonthlyFuelPrice(
        selectedPeriodKey,
        {
          ...(patch.dieselPriceNetEur !== undefined
            ? { dieselPriceNetEur: patch.dieselPriceNetEur }
            : {}),
          ...(patch.adBluePerKmEur !== undefined
            ? { adBluePerKmEur: patch.adBluePerKmEur }
            : {}),
        },
        'GLOBAL_ALL'
      );
    }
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
    if (/^\d{4}-\d{2}$/.test(selectedPeriodKey)) {
      resetMonthlyFuelPrice(selectedPeriodKey, scope === 'ALL' ? 'GLOBAL_ALL' : scope);
    }
  };

  // Independent department matrix calculations for the active period
  const divisionComparison = useMemo(() => {
    const periodMonthKeys = isAllPeriod ? null : selectedMonths;
    return operationalDepartments.map((d) => {
      const dLive = liveByScope[d] || {
        activeTrucks: 10,
        activeDrivers: 10,
        avgKmPerTruckMonth: getDefaultKmForDept(d),
        avgConsumptionL100: 29.5,
        hasLiveFleetData: false,
        hasVolvoKmData: false,
      };
      const dAnnual = annualLiveByScope[d] || dLive;
      const dCfg = buildEffectiveConfig(d, selectedPeriodKey, dLive, dAnnual);
      const dCascoStats = computeEffectiveCascoStats(d, periodMonthKeys, dCfg);
      const dRes = computeCostBreakdown(dCfg, dCascoStats.effectiveCascoEurYear);
      const dPeriodKey = selectedPeriodKey === 'ALL' ? d : `${d}::${selectedPeriodKey}`;
      const isManualLeasing = Boolean(manualLeasingMap[dPeriodKey]);
      const dLeasingStats = computeAutoLeasingStats(
        d,
        periodMonthKeys,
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
        cascoStats: dCascoStats,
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
    effectiveMonthlyFuelPrices,
    manualFleetMap,
    manualLeasingMap,
    kmMode,
    activePlatesByScopeAndMonth,
    fullState.fleet,
  ]);

  // Month-by-month breakdown strictly for the checked months (+ full chip list for selecting/unselecting)
  const monthlyBreakdown = useMemo<{
    availableChips: { monthKey: string; label: string; shortLabel: string }[];
    rows: MonthlyCostRow[];
    avgCostKm: number;
    avgBreakEvenKm: number;
    avgRecommendedKm: number;
    avgFuelPerKm: number;
    avgFixedPerKm: number;
    avgDieselPriceNetEur: number;
    avgAdBluePerKmEur: number;
    avgMonthlyDieselFleet: number;
    avgMonthlyAdBlueFleet: number;
    avgMonthlyFuelFleet: number;
    avgMonthlyTotalFleet: number;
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
      let effectiveDieselPrice = cfg.dieselPriceNetEur;
      let effectiveAdBlueKm = cfg.adBluePerKmEur;
      let hasCustomOverride = Boolean(
        savedConfigs[`${scope}::${pt.monthKey}`] ||
          effectiveMonthlyFuelPrices[`${scope}::${pt.monthKey}`] ||
          effectiveMonthlyFuelPrices[pt.monthKey]
      );

      if (scope === 'ALL' && aggregateAllFromDepts) {
        const deptItems: { dept: string; cfg: CostCalculatorConfig; res: CostCalculationResult }[] = [];
        for (const d of activeOperationalDepts) {
          const dPt = (allMonthsTrendByScope[d] || []).find((m) => m.monthKey === pt.monthKey);
          if (!dPt) continue;
          const dLive = telemetryFromTrendPoints([dPt], d, analizaRows);
          const dAnnual = annualLiveByScope[d] || dLive;
          const dCfg = buildEffectiveConfig(d, pt.monthKey, dLive, dAnnual, true, [pt.monthKey]);
          const dCasco = computeEffectiveCascoStats(d, [pt.monthKey], dCfg);
          deptItems.push({
            dept: d,
            cfg: dCfg,
            res: computeCostBreakdown(dCfg, dCasco.effectiveCascoEurYear),
          });
          if (savedConfigs[`${d}::${pt.monthKey}`] || effectiveMonthlyFuelPrices[`${d}::${pt.monthKey}`]) {
            hasCustomOverride = true;
          }
        }
        if (deptItems.length > 0) {
          res = aggregateDeptCostResults(deptItems);
          effectiveDieselPrice = res.effectiveDieselEurL;
          effectiveAdBlueKm = res.adBluePerKmEur;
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
          const mCasco = computeEffectiveCascoStats('ALL', [pt.monthKey], mCfg);
          res = computeCostBreakdown(mCfg, mCasco.effectiveCascoEurYear);
          effectiveDieselPrice = mCfg.dieselPriceNetEur;
          effectiveAdBlueKm = mCfg.adBluePerKmEur;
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
        const mCasco = computeEffectiveCascoStats(scope, [pt.monthKey], mCfg);
        res = computeCostBreakdown(mCfg, mCasco.effectiveCascoEurYear);
        effectiveDieselPrice = mCfg.dieselPriceNetEur;
        effectiveAdBlueKm = mCfg.adBluePerKmEur;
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
        dieselPriceNetEur: effectiveDieselPrice,
        adBluePerKmEur: effectiveAdBlueKm,
        dieselMonthlyFleet: res.dieselMonthlyFleet,
        adBlueMonthlyFleet: res.adBlueMonthlyFleet,
        fuelMonthlyFleet: res.fuelMonthlyFleet,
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
    const avgFuelPerKm =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.fuelPerKm, 0) / rows.length
        : 0;
    const avgFixedPerKm =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.fixedAndStaffPerKm, 0) / rows.length
        : 0;
    const avgDieselPriceNetEur =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.dieselPriceNetEur, 0) / rows.length
        : cfg.dieselPriceNetEur;
    const avgAdBluePerKmEur =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.adBluePerKmEur, 0) / rows.length
        : cfg.adBluePerKmEur;
    const avgMonthlyDieselFleet =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.dieselMonthlyFleet, 0) / rows.length
        : 0;
    const avgMonthlyAdBlueFleet =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.adBlueMonthlyFleet, 0) / rows.length
        : 0;
    const avgMonthlyFuelFleet =
      rows.length > 0
        ? rows.reduce((acc, r) => acc + r.fuelMonthlyFleet, 0) / rows.length
        : 0;
    const avgMonthlyTotalFleet =
      rows.length > 0 ? totalPeriodCostEur / rows.length : 0;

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
      avgFuelPerKm,
      avgFixedPerKm,
      avgDieselPriceNetEur,
      avgAdBluePerKmEur,
      avgMonthlyDieselFleet,
      avgMonthlyAdBlueFleet,
      avgMonthlyFuelFleet,
      avgMonthlyTotalFleet,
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
    effectiveMonthlyFuelPrices,
    manualFleetMap,
    manualLeasingMap,
    isAllPeriod,
    selectedMonths,
    activePlatesByScopeAndMonth,
    fullState.fleet,
  ]);

  const computePeriodResultForScope = (
    targetScope: SegmentScope,
    feb2027Override?: boolean,
    ets2028Override?: boolean
  ): CostCalculationResult => {
    let base: CostCalculationResult;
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
            res: computeCostBreakdown(overriddenCfg, x.cascoStats.effectiveCascoEurYear),
          };
        });
      base = aggregateDeptCostResults(deptItems);
    } else {
      const targetCfg: CostCalculatorConfig = {
        ...cfg,
        includeFeb2027Excise: feb2027Override ?? cfg.includeFeb2027Excise,
        include2028Ets2: ets2028Override ?? cfg.include2028Ets2,
      };
      base = computeCostBreakdown(targetCfg, currentCascoStats.effectiveCascoEurYear);
    }

    // Apply monthly-level Motorina & AdBlue average across active months when multi-month rows exist
    if (monthlyBreakdown.rows.length > 1 && targetScope === scope) {
      const extraDiesel =
        (feb2027Override ?? cfg.includeFeb2027Excise ? 0.14 : 0) +
        (ets2028Override ?? cfg.include2028Ets2 ? 0.15 : 0);
      const rows = monthlyBreakdown.rows;
      const n = rows.length;
      const avgMonthlyDiesel =
        rows.reduce(
          (acc, r) =>
            acc +
            (r.dieselMonthlyFleet +
              (r.consumptionL100 / 100) * extraDiesel * r.totalKm),
          0
        ) / n;
      const avgMonthlyAdBlue =
        rows.reduce((acc, r) => acc + r.adBlueMonthlyFleet, 0) / n;
      const avgFuelMonthly = avgMonthlyDiesel + avgMonthlyAdBlue;
      const avgMonthlyKm = monthlyBreakdown.totalPeriodKm / n;
      const effectiveDieselAvg =
        rows.reduce((acc, r) => acc + (r.dieselPriceNetEur + extraDiesel), 0) / n;
      const adBluePerKmAvg =
        avgMonthlyKm > 0
          ? avgMonthlyAdBlue / avgMonthlyKm
          : base.adBluePerKmEur;
      const totalMonthlyFleet =
        avgFuelMonthly +
        base.tollMonthlyFleet +
        base.driversMonthlyFleet +
        base.leasingMonthlyFleet +
        base.insMonthlyFleet +
        base.maintMonthlyFleet +
        base.tesaMonthlyFleet +
        base.otherMonthlyFleet;
      const costPerKmDriven =
        base.totalKmFleet > 0 ? totalMonthlyFleet / base.totalKmFleet : base.costPerKmDriven;
      const billedRatio = Math.max(0.1, 1 - base.emptyKmPct / 100);
      const breakEvenBilledKm = costPerKmDriven / billedRatio;
      const recommendedPriceKm = breakEvenBilledKm * (1 + base.targetMarginPct / 100);
      const monthlyRevenueBilled = recommendedPriceKm * base.totalKmFleet * billedRatio;
      const monthlyProfit = monthlyRevenueBilled - totalMonthlyFleet;

      const updatedCats = base.categories.map((cat) => {
        if (cat.key !== 'fuel') {
          return {
            ...cat,
            sharePct: totalMonthlyFleet > 0 ? (cat.monthlyFleet / totalMonthlyFleet) * 100 : 0,
          };
        }
        const dieselPerTruck = Math.round(avgMonthlyDiesel / Math.max(1, base.activeTrucks));
        const adBluePerTruck = Math.round(avgMonthlyAdBlue / Math.max(1, base.activeTrucks));
        return {
          ...cat,
          detail: `Medie/lună (${n}L): ${fmtRo(effectiveDieselAvg, 2)} €/L (${dieselPerTruck.toLocaleString('ro-RO')}€) + AdBlue ${fmtRo(adBluePerKmAvg, 3)} €/km (${adBluePerTruck.toLocaleString('ro-RO')}€)`,
          monthlyFleet: avgFuelMonthly,
          monthlyPerTruck: avgFuelMonthly / Math.max(1, base.activeTrucks),
          perKm: base.totalKmFleet > 0 ? avgFuelMonthly / base.totalKmFleet : 0,
          sharePct: totalMonthlyFleet > 0 ? (avgFuelMonthly / totalMonthlyFleet) * 100 : 0,
        };
      });

      return {
        ...base,
        effectiveDieselEurL: effectiveDieselAvg,
        adBluePerKmEur: adBluePerKmAvg,
        dieselMonthlyFleet: avgMonthlyDiesel,
        adBlueMonthlyFleet: avgMonthlyAdBlue,
        fuelMonthlyFleet: avgFuelMonthly,
        totalMonthlyFleet,
        costPerKmDriven,
        breakEvenBilledKm,
        recommendedPriceKm,
        monthlyRevenueBilled,
        monthlyProfit,
        categories: updatedCats,
      };
    }

    return base;
  };

  const result = useMemo(
    () => computePeriodResultForScope(scope),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, aggregateAllFromDepts, divisionComparison, cfg, currentCascoStats, monthlyBreakdown]
  );

  const feb2027Result = useMemo(
    () => computePeriodResultForScope(scope, true, false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, aggregateAllFromDepts, divisionComparison, cfg, currentCascoStats, monthlyBreakdown]
  );

  const ets2028Result = useMemo(
    () => computePeriodResultForScope(scope, true, true),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scope, aggregateAllFromDepts, divisionComparison, cfg, currentCascoStats, monthlyBreakdown]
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

  // Monthly Revenues & Expenses (Venituri & Cheltuieli Lunare) — multi-select departments & months
  const financialDepartments = useMemo<string[]>(() => {
    const extras = operationalDepartments.filter(
      (d) => !(CORE_FINANCIAL_DEPTS as readonly string[]).includes(d)
    );
    const list: string[] = [...CORE_FINANCIAL_DEPTS, ...extras];
    const hasLegacyCasa = Object.keys(effectiveMonthlyFinancials).some((k) =>
      k.startsWith('CASA DE EXPEDITIE::')
    );
    if (hasLegacyCasa && !list.includes('CASA DE EXPEDITIE')) {
      list.push('CASA DE EXPEDITIE');
    }
    return list;
  }, [operationalDepartments, effectiveMonthlyFinancials]);

  const isFinAllDepts =
    selectedFinDepts.includes('ALL') ||
    selectedFinDepts.length === 0 ||
    selectedFinDepts.length >= financialDepartments.length;

  const activeFinDepts = useMemo<string[]>(() => {
    if (isFinAllDepts) return financialDepartments;
    const valid = selectedFinDepts.filter((d) => financialDepartments.includes(d));
    return valid.length > 0 ? valid : financialDepartments;
  }, [isFinAllDepts, selectedFinDepts, financialDepartments]);

  const isFinAllMonths = selectedFinMonths.includes('ALL') || selectedFinMonths.length === 0;

  const handleToggleFinDept = (deptName: string) => {
    if (deptName === 'ALL') {
      setSelectedFinDepts(['ALL']);
      return;
    }
    setSelectedFinDepts((prev) => {
      const wasAll =
        prev.includes('ALL') || prev.length === 0 || prev.length >= financialDepartments.length;
      if (wasAll) {
        return [deptName];
      }
      if (prev.includes(deptName)) {
        const next = prev.filter((d) => d !== deptName);
        return next.length === 0 ? ['ALL'] : next;
      }
      const next = [...prev, deptName];
      return next.length >= financialDepartments.length ? ['ALL'] : next;
    });
  };

  const handleToggleFinMonth = (monthKey: string) => {
    setSelectedFinMonths((prev) => toggleMonthSelection(prev, monthKey));
  };

  const updateMonthlyFinancialEntry = (
    monthKey: string,
    patch: Partial<MonthlyFinancialEntry>,
    targetDept: string
  ) => {
    const key = targetDept === 'ALL' ? monthKey : `${targetDept}::${monthKey}`;
    const applyUpdate = (prev: MonthlyFinancialMap): MonthlyFinancialMap => {
      const next: MonthlyFinancialMap = { ...prev };
      const cur: MonthlyFinancialEntry = { ...(next[key] || {}) };
      if ('revenueEur' in patch) {
        if (patch.revenueEur === undefined) delete cur.revenueEur;
        else cur.revenueEur = Math.max(0, Math.round(patch.revenueEur * 100) / 100);
      }
      if ('expenseEur' in patch) {
        if (patch.expenseEur === undefined) delete cur.expenseEur;
        else cur.expenseEur = Math.max(0, Math.round(patch.expenseEur * 100) / 100);
      }
      if ('note' in patch) {
        const trimmed = (patch.note || '').trim();
        if (!trimmed) delete cur.note;
        else cur.note = trimmed.slice(0, 140);
      }
      if (
        cur.revenueEur === undefined &&
        cur.expenseEur === undefined &&
        cur.note === undefined
      ) {
        delete next[key];
      } else {
        next[key] = cur;
      }
      return sanitizeMonthlyFinancials(next);
    };

    if (isDemoMode || !onUpdateMonthlyFinancials) {
      setDemoFinancials((prev) => applyUpdate(prev));
    } else {
      onUpdateMonthlyFinancials(applyUpdate);
    }
  };

  const resetMonthlyFinancialEntry = (monthKey: string, targetDept: string) => {
    const key = targetDept === 'ALL' ? monthKey : `${targetDept}::${monthKey}`;
    const applyClear = (prev: MonthlyFinancialMap): MonthlyFinancialMap => {
      const next = { ...prev };
      delete next[key];
      return next;
    };
    if (isDemoMode || !onUpdateMonthlyFinancials) {
      setDemoFinancials((prev) => applyClear(prev));
    } else {
      onUpdateMonthlyFinancials(applyClear);
    }
  };

  const handleAddFinancialMonth = () => {
    const mk = newFinancialMonthKey.trim();
    if (!/^\d{4}-\d{2}$/.test(mk)) return;
    setCustomAddedMonths((prev) => (prev.includes(mk) ? prev : [...prev, mk]));
    if (!isFinAllMonths && !selectedFinMonths.includes(mk)) {
      setSelectedFinMonths((prev) => [...prev, mk].sort());
    }
  };

  const monthlyFinancialOverview = useMemo(() => {
    const monthSet = new Set<string>();
    for (const c of monthlyBreakdown.availableChips) {
      monthSet.add(c.monthKey);
    }
    for (const mk of customAddedMonths) {
      if (/^\d{4}-\d{2}$/.test(mk)) monthSet.add(mk);
    }
    for (const k of Object.keys(effectiveMonthlyFinancials)) {
      const directMatch = k.match(/^(\d{4}-\d{2})$/);
      const scopedMatch = k.match(/^.+::(\d{4}-\d{2})$/);
      const mk = directMatch?.[1] || scopedMatch?.[1];
      if (mk) monthSet.add(mk);
    }
    if (monthSet.size === 0) {
      const now = new Date();
      const y = now.getFullYear();
      for (let m = 1; m <= 12; m += 1) {
        monthSet.add(`${y}-${String(m).padStart(2, '0')}`);
      }
    }

    const sortedMonthKeys = Array.from(monthSet).sort((a, b) => a.localeCompare(b));
    const availableFinMonthChips = sortedMonthKeys.map((mk) => ({
      monthKey: mk,
      label: formatMonthKeyLongRo(mk),
      shortLabel: formatMonthKeyShortRo(mk),
    }));

    const visibleMonthKeys = isFinAllMonths
      ? sortedMonthKeys
      : sortedMonthKeys.filter((mk) => selectedFinMonths.includes(mk));

    const getDeptMonthTelemetryCost = (
      deptName: string,
      mk: string
    ): { totalKm: number; calculatedCostEur: number | null } => {
      if (deptName.startsWith('CASA DE EXPEDITIE')) {
        return { totalKm: 0, calculatedCostEur: null };
      }
      const deptPt = (allMonthsTrendByScope[deptName] || []).find((m) => m.monthKey === mk);
      if (!deptPt) return { totalKm: 0, calculatedCostEur: null };
      const dLive = telemetryFromTrendPoints([deptPt], deptName, analizaRows);
      const dAnnual = annualLiveByScope[deptName] || dLive;
      const dCfg = buildEffectiveConfig(deptName, mk, dLive, dAnnual, true, [mk]);
      const dCasco = computeEffectiveCascoStats(deptName, [mk], dCfg);
      const dRes = computeCostBreakdown(dCfg, dCasco.effectiveCascoEurYear);
      return { totalKm: dRes.totalKmFleet, calculatedCostEur: dRes.totalMonthlyFleet };
    };

    const singleDept = activeFinDepts.length === 1 ? activeFinDepts[0] : null;

    const rows = visibleMonthKeys.map((mk) => {
      const deptBreakdown = activeFinDepts.map((deptName) => {
        const entry = effectiveMonthlyFinancials[`${deptName}::${mk}`];
        const rev = entry?.revenueEur;
        const exp = entry?.expenseEur;
        const note = entry?.note || '';
        const hasVal = rev !== undefined || exp !== undefined;
        const profit = (rev ?? 0) - (exp ?? 0);
        const margin = (rev ?? 0) > 0 ? (profit / (rev ?? 0)) * 100 : (exp ?? 0) > 0 ? -100 : 0;
        const telem = getDeptMonthTelemetryCost(deptName, mk);
        return {
          dept: deptName,
          revenueEur: rev,
          expenseEur: exp,
          profitEur: profit,
          marginPct: margin,
          note,
          hasAnyValue: hasVal,
          totalKm: telem.totalKm,
          calculatedFleetCostEur: telem.calculatedCostEur,
          revenuePerKm: telem.totalKm > 0 && rev !== undefined ? rev / telem.totalKm : null,
          expensePerKm: telem.totalKm > 0 && exp !== undefined ? exp / telem.totalKm : null,
        };
      });

      let revenueEur: number | undefined;
      let expenseEur: number | undefined;
      let hasAnyRev = false;
      let hasAnyExp = false;
      let revSum = 0;
      let expSum = 0;
      let kmSum = 0;
      let calcCostSum = 0;
      let hasCalcCost = false;

      for (const dItem of deptBreakdown) {
        if (dItem.revenueEur !== undefined) {
          revSum += dItem.revenueEur;
          hasAnyRev = true;
        }
        if (dItem.expenseEur !== undefined) {
          expSum += dItem.expenseEur;
          hasAnyExp = true;
        }
        kmSum += dItem.totalKm;
        if (dItem.calculatedFleetCostEur !== null) {
          calcCostSum += dItem.calculatedFleetCostEur;
          hasCalcCost = true;
        }
      }

      // Preserve legacy unscoped YYYY-MM entry only when viewing TOTAL (all depts) and no dept entries exist for that month
      const legacyGlobal = isFinAllDepts ? effectiveMonthlyFinancials[mk] : undefined;
      if (!hasAnyRev && !hasAnyExp && legacyGlobal && (legacyGlobal.revenueEur !== undefined || legacyGlobal.expenseEur !== undefined)) {
        revenueEur = legacyGlobal.revenueEur;
        expenseEur = legacyGlobal.expenseEur;
      } else {
        revenueEur = hasAnyRev ? Math.round(revSum * 100) / 100 : undefined;
        expenseEur = hasAnyExp ? Math.round(expSum * 100) / 100 : undefined;
      }

      const revVal = revenueEur ?? 0;
      const expVal = expenseEur ?? 0;
      const hasAnyValue = revenueEur !== undefined || expenseEur !== undefined;
      const profitEur = revVal - expVal;
      const marginPct = revVal > 0 ? (profitEur / revVal) * 100 : expVal > 0 ? -100 : 0;
      const revenuePerKm = kmSum > 0 && revenueEur !== undefined ? revenueEur / kmSum : null;
      const expensePerKm = kmSum > 0 && expenseEur !== undefined ? expenseEur / kmSum : null;
      const singleItem = singleDept ? deptBreakdown[0] : null;

      return {
        monthKey: mk,
        label: formatMonthKeyLongRo(mk),
        shortLabel: formatMonthKeyShortRo(mk),
        totalKm: kmSum,
        calculatedFleetCostEur: hasCalcCost ? calcCostSum : null,
        revenueEur,
        expenseEur,
        revChart: revVal,
        expChart: expVal,
        profitChart: hasAnyValue ? profitEur : 0,
        profitEur,
        marginPct,
        revenuePerKm,
        expensePerKm,
        note: singleItem ? singleItem.note : legacyGlobal?.note || '',
        hasAnyValue,
        deptBreakdown,
      };
    });

    const deptSummaries = activeFinDepts.map((deptName) => {
      let dRev = 0;
      let dExp = 0;
      let dKm = 0;
      let monthsCompleted = 0;
      for (const r of rows) {
        const match = r.deptBreakdown.find((d) => d.dept === deptName);
        if (!match) continue;
        if (match.revenueEur !== undefined) dRev += match.revenueEur;
        if (match.expenseEur !== undefined) dExp += match.expenseEur;
        dKm += match.totalKm;
        if (match.hasAnyValue) monthsCompleted += 1;
      }
      const dProfit = dRev - dExp;
      const dMargin = dRev > 0 ? (dProfit / dRev) * 100 : dExp > 0 ? -100 : 0;
      return {
        dept: deptName,
        revenueEur: Math.round(dRev * 100) / 100,
        expenseEur: Math.round(dExp * 100) / 100,
        profitEur: Math.round(dProfit * 100) / 100,
        marginPct: dMargin,
        totalKm: dKm,
        monthsCompleted,
      };
    });

    const enteredRows = rows.filter((r) => r.hasAnyValue);
    const totalRevenueEur = rows.reduce((acc, r) => acc + (r.revenueEur ?? 0), 0);
    const totalExpenseEur = rows.reduce((acc, r) => acc + (r.expenseEur ?? 0), 0);
    const totalProfitEur = totalRevenueEur - totalExpenseEur;
    const avgMarginPct = totalRevenueEur > 0 ? (totalProfitEur / totalRevenueEur) * 100 : 0;

    return {
      availableFinMonthChips,
      rows,
      deptSummaries,
      enteredCount: enteredRows.length,
      totalRevenueEur,
      totalExpenseEur,
      totalProfitEur,
      avgMarginPct,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    monthlyBreakdown.availableChips,
    customAddedMonths,
    effectiveMonthlyFinancials,
    isFinAllMonths,
    selectedFinMonths,
    isFinAllDepts,
    activeFinDepts,
    allMonthsTrendByScope,
    annualLiveByScope,
    analizaRows,
    savedConfigs,
    effectiveMonthlyFuelPrices,
    manualFleetMap,
    manualLeasingMap,
    kmMode,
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
        title: `Calculator Costuri & Tarif Minim / KM — ${scope === 'ALL' ? 'Toata Flota' : scope}`,
        subtitle: `Perioada: ${periodLabel} · ${result.activeTrucks} camioane · ${fmtRo(result.leasingPct, 0)}% leasing · ${result.kmPerTruck.toLocaleString('ro-RO')} km/cam/luna`,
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
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
            Costuri &amp; Tarif / KM
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Rulaj: <span className="font-semibold text-slate-700">{kmMode === 'live' ? 'Media din Telematică' : '8k INTERN / 10k EXTERN'}</span> ·{' '}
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
            <span>{hideCalculation ? 'Arată calcul' : 'Ascunde calcul'}</span>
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
              onClick={() => setKmMode('live')}
              title="Calculează automat media de km din rapoartele de Telematică"
              className={`rounded-lg px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                kmMode === 'live'
                  ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              KM Telematică
            </button>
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
              8k / 10k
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
                  Cost / KM ({scope === 'ALL' ? 'Flotă' : scope})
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
                  Break-Even
                </div>
                <div className="mt-1 font-mono-num text-2xl font-bold text-amber-700 whitespace-nowrap tabular-nums">
                  {fmtRo(result.breakEvenBilledKm, 2)}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">€/km fact.</span>
                </div>
                <div className="mt-1 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                  Include {fmtRo(result.emptyKmPct, 0)}% km goi
                </div>
              </div>

              <div className="min-w-0 p-4 bg-emerald-50/40">
                <div className="text-xs font-semibold text-emerald-800 whitespace-nowrap truncate">
                  Tarif Minim ({isAllPeriod ? 'Medie' : periodLabel})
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
                  Proiecție ’27–’28
                </div>
                <div className="mt-1 font-mono-num text-lg font-bold text-slate-900 whitespace-nowrap tabular-nums">
                  Feb ’27:{' '}
                  <span className="text-orange-700">{fmtRo(feb2027Result.recommendedPriceKm, 2)}</span>{' '}
                  <span className="text-slate-300">·</span> Ian ’28:{' '}
                  <span className="text-red-700">{fmtRo(ets2028Result.recommendedPriceKm, 2)}</span>
                </div>
                <div className="mt-1 text-[11px] font-mono-num text-slate-500 whitespace-nowrap truncate tabular-nums">
                  Total: {Math.round(result.totalMonthlyFleet).toLocaleString('ro-RO')} €/lună
                </div>
              </div>
            </section>

            {/* Future Regulations Scenario Switches */}
            {!hideCalculation && (
              <div
                data-pdf-hide="true"
                className="rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="font-semibold text-slate-800">
                  Scenarii 2027–2028 ({isAggregatedAllView ? 'toate dept.' : scope}):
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
                      <span className="font-semibold text-slate-900">Feb ’27:</span> +0,14 €/L acciză &amp; +0,02 €/km taxe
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
                      <span className="font-semibold text-slate-900">Ian ’28 (ETS2):</span> +0,15 €/L carbon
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
                <div className="border-b border-slate-100 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Layers className="h-4 w-4 text-emerald-700" />
                      <span>Costuri Departamente ({periodLabel})</span>
                    </h3>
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
                          (an ≥{allLeasingStats.minYear} · {fmtRo(allLeasingStats.pct, 1)}%)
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
                        <span>Agregă dept.</span>
                      </label>
                    )}

                    <button
                      type="button"
                      data-pdf-hide="true"
                      onClick={() => setHideCalculation(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                    >
                      <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                      <span>Ascunde calcul</span>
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
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Service Camioane (€)</th>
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
                                  {live.hasVolvoKmData ? 'telematică' : 'real'}: {live.avgKmPerTruckMonth.toLocaleString('ro-RO')}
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
                                ariaLabel={`Service Camioane ${dept}`}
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
                                step={0.01}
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
                          Toată Flota (Agregat)
                        </h3>
                        <span className="font-mono-num text-[11px] font-semibold text-emerald-700">
                          {result.activeTrucks} cam. · {result.totalKmFleet.toLocaleString('ro-RO')} km/lună
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Însumează automat cheltuielile și kilometrii din ({activeOperationalDepts.join(', ')}).
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {operationalDepartments.map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setScope(d)}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-emerald-300 hover:bg-emerald-50/60 transition-colors"
                          >
                            Editează {d}
                          </button>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>Vrei editare manuală globală?</span>
                        <button
                          type="button"
                          onClick={() => setAggregateAllFromDepts(false)}
                          className="font-semibold text-slate-800 underline underline-offset-2 hover:text-emerald-700 shrink-0"
                        >
                          Editare manuală
                        </button>
                      </div>
                    </section>
                  ) : (
                    <>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800">
                          Departament:{' '}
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
                            Revino la agregare
                          </button>
                        )}
                      </div>

                      {/* Group 1: Flota & Rulaj */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            1. Flotă &amp; Rulaj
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
                            label="KM medii / camion"
                            value={cfg.avgKmPerTruckMonth}
                            onChange={(v) =>
                              updateCfg({ avgKmPerTruckMonth: Math.max(100, Math.round(v)) }, true)
                            }
                            unit="km"
                            step={250}
                            min={100}
                            hint={
                              currentLive.hasLiveFleetData
                                ? `${currentLive.hasVolvoKmData ? 'Telematică' : 'Real'}: ${currentLive.avgKmPerTruckMonth.toLocaleString('ro-RO')}`
                                : undefined
                            }
                          />
                          <NumberInputField
                            label="Consum mediu"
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
                                title="Aplică durata leasingului și ratele pe toate departamentele"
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
                            label="Durată rate"
                            value={cfg.leasingYears}
                            onChange={(v) => updateCfg({ leasingYears: Math.round(v) })}
                            unit="ani"
                            step={1}
                            min={0}
                            max={12}
                            hint={`an ≥ ${currentLeasingStats.minYear}`}
                          />
                          <NumberInputField
                            label="Flotă în leasing"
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
                                  ? 'Auto flotă'
                                  : undefined
                            }
                          />
                          <NumberInputField
                            label="Cap Tractor"
                            value={cfg.leasingTractorEurMonth}
                            onChange={(v) => updateCfg({ leasingTractorEurMonth: v })}
                            unit="€/lună"
                            step={50}
                          />
                          <NumberInputField
                            label="Semiremorcă"
                            value={cfg.leasingTrailerEurMonth}
                            onChange={(v) => updateCfg({ leasingTrailerEurMonth: v })}
                            unit="€/lună"
                            step={20}
                          />
                        </div>
                        {currentLeasingStats.hasFleetYearData && (
                          <div className="rounded-lg bg-indigo-50/60 border border-indigo-100 px-2.5 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2">
                            <span className="text-indigo-900">
                              Auto ({cfg.leasingYears} ani, ≥{currentLeasingStats.minYear}):{' '}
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
                          <span>Medie ({fmtRo(cfg.leasingPct, 1)}%):</span>
                          <span className="font-semibold text-slate-800">
                            {Math.round(result.leasingMonthlyFleet / Math.max(1, cfg.activeTrucks)).toLocaleString('ro-RO')} €/cam./lună ·{' '}
                            {fmtRo(result.leasingMonthlyFleet / Math.max(1, result.totalKmFleet), 3)} €/km
                          </span>
                        </div>
                      </section>

                      {/* Group 3: Asigurari RCA, CASCO, CMR */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            3. Asigurări ({scope})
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
                                    cascoProgressive: cfg.cascoProgressive,
                                    cascoDropPctPerYear: cfg.cascoDropPctPerYear,
                                    cascoMinPct: cfg.cascoMinPct,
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
                            label="RCA"
                            value={cfg.rcaEurYear}
                            onChange={(v) => updateCfg({ rcaEurYear: v })}
                            unit="€/an"
                            step={50}
                          />
                          <NumberInputField
                            label={cfg.cascoProgressive ? 'CASCO (nou)' : 'CASCO'}
                            value={cfg.cascoEurYear}
                            onChange={(v) => updateCfg({ cascoEurYear: v })}
                            unit="€/an"
                            step={100}
                            hint={
                              cfg.cascoProgressive
                                ? `Ef: ${Math.round(currentCascoStats.effectiveCascoEurYear)}€`
                                : undefined
                            }
                          />
                          <NumberInputField
                            label="CMR"
                            value={cfg.cmrEurYear}
                            onChange={(v) => updateCfg({ cmrEurYear: v })}
                            unit="€/an"
                            step={50}
                          />
                        </div>

                        <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-emerald-950">
                              <input
                                type="checkbox"
                                checked={Boolean(cfg.cascoProgressive)}
                                onChange={(e) =>
                                  updateCfg({
                                    cascoProgressive: e.target.checked,
                                    cascoDropPctPerYear: cfg.cascoDropPctPerYear ?? 10,
                                    cascoMinPct: cfg.cascoMinPct ?? 30,
                                  })
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-700"
                              />
                              <span>CASCO scade progresiv</span>
                            </label>
                            {cfg.cascoProgressive && (
                              <span className="font-mono-num text-[11px] font-semibold text-emerald-800">
                                Medie flotă ({fmtRo(currentCascoStats.avgAge, 1)} ani):{' '}
                                {Math.round(currentCascoStats.effectiveCascoEurYear).toLocaleString('ro-RO')} €/an ({fmtRo(currentCascoStats.avgFactorPct, 0)}%)
                              </span>
                            )}
                          </div>
                          {cfg.cascoProgressive && (
                            <div className="grid grid-cols-2 gap-3 pt-1">
                              <NumberInputField
                                label="Scădere anuală"
                                value={cfg.cascoDropPctPerYear ?? 10}
                                onChange={(v) => updateCfg({ cascoDropPctPerYear: v })}
                                unit="%/an"
                                step={1}
                                min={0}
                                max={50}
                              />
                              <NumberInputField
                                label="Plafon minim"
                                value={cfg.cascoMinPct ?? 30}
                                onChange={(v) => updateCfg({ cascoMinPct: v })}
                                unit="% din nou"
                                step={5}
                                min={0}
                                max={100}
                              />
                            </div>
                          )}
                        </div>
                      </section>

                      {/* Group 4: Salarii Soferi & TESA */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            4. Salarii &amp; TESA ({scope})
                          </h3>
                          <span className="font-mono-num text-[11px] text-slate-500 whitespace-nowrap">
                            TESA: {Math.round(cfg.tesaTotalEurMonth / Math.max(1, cfg.activeTrucks))} €/cam.
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <NumberInputField
                            label="Salariu șofer"
                            value={cfg.driverSalaryEurMonth}
                            onChange={(v) => updateCfg({ driverSalaryEurMonth: v })}
                            unit="€/lună"
                            step={50}
                          />
                          <NumberInputField
                            label="Diurnă șofer"
                            value={cfg.driverDiurnaEurMonth}
                            onChange={(v) => updateCfg({ driverDiurnaEurMonth: v })}
                            unit="€/lună"
                            step={50}
                          />
                          <NumberInputField
                            label={`TESA (${scope})`}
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
                            5. Service &amp; Adiționale ({scope})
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
                            label="Service Camioane"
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
                            label="Alte fixe"
                            value={cfg.otherFixedEurMonth}
                            onChange={(v) => updateCfg({ otherFixedEurMonth: v })}
                            unit="€/lună"
                            step={25}
                            hint="GPS, parcări"
                          />
                        </div>
                      </section>

                      {/* Group 6: Motorina, Taxe Drum, KM Goi & Marja */}
                      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2 gap-2">
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800 truncate">
                            6. Combustibil, Taxe &amp; Marjă ({scope})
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
                              <span>Comb.+Marjă toate</span>
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <NumberInputField
                            label="Motorină fără TVA"
                            value={cfg.dieselPriceNetEur}
                            onChange={(v) => updateCfg({ dieselPriceNetEur: v })}
                            unit="€/L"
                            step={0.01}
                            hint={
                              monthlyBreakdown.rows.length > 1
                                ? `Med/L: ${fmtRo(result.effectiveDieselEurL, 2)}€`
                                : undefined
                            }
                          />
                          <NumberInputField
                            label="AdBlue"
                            value={cfg.adBluePerKmEur}
                            onChange={(v) => updateCfg({ adBluePerKmEur: v })}
                            unit="€/km"
                            step={0.001}
                            hint={
                              monthlyBreakdown.rows.length > 1
                                ? `Med: ${fmtRo(result.adBluePerKmEur, 3)}€`
                                : undefined
                            }
                          />
                          <NumberInputField
                            label="Taxe drum"
                            value={cfg.tollPerKmEur}
                            onChange={(v) => updateCfg({ tollPerKmEur: v })}
                            unit="€/km"
                            step={0.01}
                          />
                          <NumberInputField
                            label="KM goi"
                            value={cfg.emptyKmPct}
                            onChange={(v) => updateCfg({ emptyKmPct: v })}
                            unit="%"
                            step={1}
                            max={60}
                          />
                          <NumberInputField
                            label="Marjă țintă"
                            value={cfg.targetMarginPct}
                            onChange={(v) => updateCfg({ targetMarginPct: v })}
                            unit="%"
                            step={0.5}
                            max={50}
                          />
                        </div>
                        <div className="rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-1.5 text-[11px] font-mono-num text-slate-600 flex flex-wrap items-center justify-between gap-2">
                          <span>Medie lunară Motorină &amp; AdBlue:</span>
                          <span className="font-semibold text-slate-900">
                            {Math.round(result.dieselMonthlyFleet / Math.max(1, result.activeTrucks)).toLocaleString('ro-RO')} € mot. +{' '}
                            {Math.round(result.adBlueMonthlyFleet / Math.max(1, result.activeTrucks)).toLocaleString('ro-RO')} € AdBlue /cam./lună
                          </span>
                        </div>
                      </section>
                    </>
                  )}
                </div>
              )}

              {/* Right: Visual Breakdown & Detailed Table */}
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
                        Structură Cost / KM — {scope === 'ALL' ? 'Flotă' : scope} ({periodLabel})
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {fmtRo(result.costPerKmDriven, 2)} €/km ·{' '}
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
                        <Bar dataKey="perKm" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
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
                      Detaliere Costuri ({result.activeTrucks} cam. · {scope === 'ALL' ? 'Flotă' : scope})
                    </h3>
                    <span className="font-mono-num text-[11px] font-semibold text-slate-600">
                      {Math.round(result.totalMonthlyFleet).toLocaleString('ro-RO')} €/lună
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

            {/* Monthly Motorina & AdBlue Average Price Grid (Included in Backup) */}
            {!hideCalculation && monthlyBreakdown.availableChips.length > 0 && (
              <section
                data-pdf-hide="true"
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Fuel className="h-4 w-4 text-slate-700" />
                      <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                        Prețuri Medii Lunare — Motorină &amp; AdBlue
                      </h3>
                      <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        {Object.keys(effectiveMonthlyFuelPrices).length > 0
                          ? `${Object.keys(effectiveMonthlyFuelPrices).length} salvate în backup`
                          : 'Inclus în backup'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Setează prețul mediu lunar pentru Motorină (€/L) și AdBlue (€/km). Se salvează automat și se exportă în backup.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {scope !== 'ALL' && (
                      <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setMonthlyFuelApplyScope('ALL_DEPTS')}
                          className={`rounded-lg px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                            monthlyFuelApplyScope === 'ALL_DEPTS'
                              ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Toate dept.
                        </button>
                        <button
                          type="button"
                          onClick={() => setMonthlyFuelApplyScope('CURRENT_DEPT')}
                          className={`rounded-lg px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                            monthlyFuelApplyScope === 'CURRENT_DEPT'
                              ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Doar {scope}
                        </button>
                      </div>
                    )}

                    {onExportBackup && (
                      <button
                        type="button"
                        onClick={() => void onExportBackup()}
                        title="Exportă backup criptat (.cfbackup.json) cu toate prețurile lunare Motorină & AdBlue incluse"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5 text-emerald-700" />
                        <span>Export Backup</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                  {monthlyBreakdown.availableChips.map((chip) => {
                    const targetMode: 'GLOBAL_ALL' | SegmentScope =
                      scope === 'ALL' || monthlyFuelApplyScope === 'ALL_DEPTS'
                        ? 'GLOBAL_ALL'
                        : scope;
                    const rowMatch = monthlyBreakdown.rows.find((r) => r.monthKey === chip.monthKey);
                    const hasAnyDeptOverrideForMonth = Object.keys(effectiveMonthlyFuelPrices).some(
                      (k) => k.endsWith(`::${chip.monthKey}`)
                    );
                    const resolved =
                      targetMode === 'GLOBAL_ALL'
                        ? {
                            dieselPriceNetEur:
                              effectiveMonthlyFuelPrices[chip.monthKey]?.dieselPriceNetEur ??
                              rowMatch?.dieselPriceNetEur ??
                              cfg.dieselPriceNetEur,
                            adBluePerKmEur:
                              effectiveMonthlyFuelPrices[chip.monthKey]?.adBluePerKmEur ??
                              rowMatch?.adBluePerKmEur ??
                              cfg.adBluePerKmEur,
                            hasCustomFuel: Boolean(
                              effectiveMonthlyFuelPrices[chip.monthKey] ||
                                hasAnyDeptOverrideForMonth
                            ),
                          }
                        : resolveMonthlyFuelPair(
                            scope,
                            chip.monthKey,
                            cfg.dieselPriceNetEur,
                            cfg.adBluePerKmEur
                          );
                    const isMonthIncluded = isAllPeriod || selectedMonths.includes(chip.monthKey);

                    return (
                      <div
                        key={chip.monthKey}
                        className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
                          isMonthIncluded
                            ? 'border-emerald-200 bg-emerald-50/25'
                            : 'border-slate-200 bg-slate-50/40 opacity-80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold text-slate-900">
                            {chip.shortLabel}
                          </span>
                          {resolved.hasCustomFuel ? (
                            <button
                              type="button"
                              onClick={() => resetMonthlyFuelPrice(chip.monthKey, targetMode)}
                              title="Resetează prețul acestei luni"
                              className="text-[10px] font-semibold text-indigo-700 hover:text-red-700"
                            >
                              Reset
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">implicit</span>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-slate-600">Mot. €/L</span>
                            <CompactTableInput
                              ariaLabel={`Motorina EUR/L ${chip.label}`}
                              value={Number(resolved.dieselPriceNetEur.toFixed(3))}
                              step={0.01}
                              widthClass="w-16"
                              onChange={(v) =>
                                updateMonthlyFuelPrice(
                                  chip.monthKey,
                                  { dieselPriceNetEur: v },
                                  targetMode
                                )
                              }
                            />
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-medium text-slate-600">AdBlue €/km</span>
                            <CompactTableInput
                              ariaLabel={`AdBlue EUR/km ${chip.label}`}
                              value={Number(resolved.adBluePerKmEur.toFixed(4))}
                              step={0.001}
                              widthClass="w-16"
                              onChange={(v) =>
                                updateMonthlyFuelPrice(
                                  chip.monthKey,
                                  { adBluePerKmEur: v },
                                  targetMode
                                )
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {monthlyBreakdown.rows.length > 0 && (
                  <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-1.5 text-[11px] font-mono-num text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Medie perioadă activă ({monthlyBreakdown.rows.length}{' '}
                      {monthlyBreakdown.rows.length === 1 ? 'lună' : 'luni'}):
                    </span>
                    <span className="font-semibold text-slate-900">
                      Motorină {fmtRo(monthlyBreakdown.avgDieselPriceNetEur, 2)} €/L · AdBlue{' '}
                      {fmtRo(monthlyBreakdown.avgAdBluePerKmEur, 3)} €/km
                    </span>
                  </div>
                )}
              </section>
            )}

            {/* Full Monthly Breakdown Section (Chart + Clickable Monthly Table) */}
            {monthlyBreakdown.rows.length > 0 && (
              <section
                data-pdf-block="true"
                className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
              >
                <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                      Evoluție Lunară — {scope === 'ALL' ? 'Toată Flota' : scope}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Motorină &amp; AdBlue calculate la nivel de lună · click pe rând pentru inspecție
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {monthlyBreakdown.minPriceMonth && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 font-mono-num text-[11px] text-emerald-900">
                        Min:{' '}
                        <span className="font-bold">
                          {monthlyBreakdown.minPriceMonth.shortLabel} ({fmtRo(monthlyBreakdown.minPriceMonth.recommendedPriceKm, 2)} €/km)
                        </span>
                      </div>
                    )}
                    {monthlyBreakdown.maxPriceMonth && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1 font-mono-num text-[11px] text-amber-900">
                        Max:{' '}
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
                                  <span className="text-slate-500 font-sans">Consum Telematică:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {fmtRo(row.consumptionL100, 1)} L/100
                                  </span>
                                  <span className="text-slate-500 font-sans">Motorină + AdBlue:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {Math.round(row.fuelMonthlyFleet).toLocaleString('ro-RO')} €/lună
                                  </span>
                                  <span className="text-slate-500 font-sans">Fixe + Salarii + Leasing:</span>
                                  <span className="text-right font-semibold text-slate-800">
                                    {fmtRo(row.fixedAndStaffPerKm, 3)} €/km
                                  </span>
                                  <span className="text-slate-600 font-sans font-semibold">Cost total operare:</span>
                                  <span className="text-right font-bold text-slate-900">
                                    {fmtRo(row.costPerKmDriven, 3)} €/km
                                  </span>
                                  <span className="text-amber-700 font-sans font-semibold">Break-even:</span>
                                  <span className="text-right font-bold text-amber-700">
                                    {fmtRo(row.breakEvenBilledKm, 3)} €/km
                                  </span>
                                  <span className="text-emerald-800 font-sans font-bold">Tarif minim:</span>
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
                          name="Combustibil + Taxe (€/km)"
                          stackId="cost"
                          fill="#334155"
                          barSize={24}
                          radius={[0, 0, 0, 0]}
                          isAnimationActive={false}
                        />
                        <Bar
                          dataKey="fixedAndStaffPerKm"
                          name="Fixe + Salarii + Leasing (€/km)"
                          stackId="cost"
                          fill="#6366f1"
                          barSize={24}
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="breakEvenBilledKm"
                          name="Break-Even (€/km)"
                          stroke="#d97706"
                          strokeWidth={2}
                          strokeDasharray="4 4"
                          dot={{ r: 3, fill: '#d97706' }}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="recommendedPriceKm"
                          name="Tarif Minim (€/km)"
                          stroke="#047857"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: '#047857', strokeWidth: 1.5, stroke: '#ffffff' }}
                          isAnimationActive={false}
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
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Cam./Șof.</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">KM Flotă</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">KM/Cam.</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Consum</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Mot. €/L</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">AdBlue</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Comb./Lună</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Fixe+Sal.</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Cost/KM</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Cheltuieli</th>
                        <th className="px-2 py-2.5 font-semibold text-right whitespace-nowrap">Break-Even</th>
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
                          <td className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {row.trucks} / {row.drivers}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {row.totalKm.toLocaleString('ro-RO')}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num font-medium text-slate-800 whitespace-nowrap tabular-nums">
                            {row.kmPerTruck.toLocaleString('ro-RO')}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {fmtRo(row.consumptionL100, 1)}
                          </td>
                          <td
                            className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums"
                            onClick={(e) => {
                              if (!hideCalculation) e.stopPropagation();
                            }}
                          >
                            {!hideCalculation ? (
                              <CompactTableInput
                                ariaLabel={`Motorina EUR/L ${row.label}`}
                                value={Number(row.dieselPriceNetEur.toFixed(3))}
                                step={0.01}
                                widthClass="w-15"
                                onChange={(v) =>
                                  updateMonthlyFuelPrice(
                                    row.monthKey,
                                    { dieselPriceNetEur: v },
                                    scope === 'ALL' ? 'GLOBAL_ALL' : scope
                                  )
                                }
                              />
                            ) : (
                              <span>{fmtRo(row.dieselPriceNetEur, 2)} €</span>
                            )}
                          </td>
                          <td
                            className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums"
                            onClick={(e) => {
                              if (!hideCalculation) e.stopPropagation();
                            }}
                          >
                            {!hideCalculation ? (
                              <CompactTableInput
                                ariaLabel={`AdBlue EUR/km ${row.label}`}
                                value={Number(row.adBluePerKmEur.toFixed(4))}
                                step={0.001}
                                widthClass="w-16"
                                onChange={(v) =>
                                  updateMonthlyFuelPrice(
                                    row.monthKey,
                                    { adBluePerKmEur: v },
                                    scope === 'ALL' ? 'GLOBAL_ALL' : scope
                                  )
                                }
                              />
                            ) : (
                              <span>{fmtRo(row.adBluePerKmEur, 3)} €</span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            <div>{Math.round(row.fuelMonthlyFleet).toLocaleString('ro-RO')} €</div>
                            <div className="text-[10px] text-slate-400">{fmtRo(row.fuelPerKm, 3)} €/km</div>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {fmtRo(row.fixedAndStaffPerKm, 3)} €
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap tabular-nums">
                            {fmtRo(row.costPerKmDriven, 3)} €
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num text-slate-700 whitespace-nowrap tabular-nums">
                            {Math.round(row.totalMonthlyFleet).toLocaleString('ro-RO')} €
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono-num font-semibold text-amber-700 whitespace-nowrap tabular-nums">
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
                          MEDIE / LUNĂ ({monthlyBreakdown.rows.length} L)
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {result.activeTrucks} / {result.activeDrivers}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {monthlyBreakdown.totalPeriodKm.toLocaleString('ro-RO')}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {result.kmPerTruck.toLocaleString('ro-RO')}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {fmtRo(result.avgConsumptionL100, 1)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgDieselPriceNetEur, 2)} €
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgAdBluePerKmEur, 3)} €
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          <div>{Math.round(monthlyBreakdown.avgMonthlyFuelFleet).toLocaleString('ro-RO')} €</div>
                          <div className="text-[10px] text-slate-300">{fmtRo(monthlyBreakdown.avgFuelPerKm, 3)} €/km</div>
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgFixedPerKm, 3)} €
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold whitespace-nowrap tabular-nums">
                          {fmtRo(monthlyBreakdown.avgCostKm, 3)} €
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                          <div>{Math.round(monthlyBreakdown.avgMonthlyTotalFleet).toLocaleString('ro-RO')} €</div>
                          <div className="text-[10px] text-slate-300">/lună</div>
                        </td>
                        <td className="px-2 py-2.5 text-right font-bold text-amber-300 whitespace-nowrap tabular-nums">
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

            {/* Monthly Revenues & Expenses Tracker (Venituri & Cheltuieli Lunare) */}
            <section
              data-pdf-block="true"
              className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.035)] overflow-hidden"
            >
              <div className="border-b border-slate-100 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Wallet className="h-4 w-4 text-emerald-700" />
                    <h3 className="font-display text-xs sm:text-sm font-bold text-slate-900">
                      Venit / Cheltuială pe Departamente &amp; Luni (€) —{' '}
                      {isFinAllDepts
                        ? 'TOTAL'
                        : activeFinDepts.join(' + ')}
                    </h3>
                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      {monthlyFinancialOverview.enteredCount > 0
                        ? `${monthlyFinancialOverview.enteredCount} luni completate · salvat în backup`
                        : 'Salvat automat în backup'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Selectează unul sau mai multe departamente (EXTERN, COMUNITATE, INTERN, CASA DE EXPEDITIE INTERN, CASA DE EXPEDITIE EXTERN, TOTAL) și lunile dorite.
                  </p>
                </div>

                <div data-pdf-hide="true" className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1">
                    <input
                      type="month"
                      aria-label="Alege lună nouă pentru venituri și cheltuieli"
                      value={newFinancialMonthKey}
                      onChange={(e) => setNewFinancialMonthKey(e.target.value)}
                      className="bg-transparent text-xs font-medium text-slate-800 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddFinancialMonth}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Adaugă lună</span>
                    </button>
                  </div>

                  {onExportBackup && (
                    <button
                      type="button"
                      onClick={() => void onExportBackup()}
                      title="Exportă backup criptat cu veniturile și cheltuielile lunare incluse"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Export Backup</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Department Multi-Select + Month Multi-Select Filters */}
              <div
                data-pdf-hide="true"
                className="border-b border-slate-100 bg-slate-50/50 px-4 py-3 space-y-2.5"
              >
                {/* Department Multi-Select Strip */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                    <Layers className="h-3.5 w-3.5 text-slate-400" />
                    Departamente:
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleFinDept('ALL')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      isFinAllDepts
                        ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    TOTAL ({financialDepartments.length})
                  </button>
                  {financialDepartments.map((deptName) => {
                    const checked = !isFinAllDepts && activeFinDepts.includes(deptName);
                    return (
                      <button
                        key={deptName}
                        type="button"
                        onClick={() => handleToggleFinDept(deptName)}
                        title={
                          isFinAllDepts
                            ? `Selectează doar ${deptName}`
                            : checked
                              ? `Debifează ${deptName}`
                              : `Adaugă ${deptName} la selecție`
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          checked
                            ? 'bg-emerald-700 text-white font-semibold shadow-2xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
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
                        <span>{deptName}</span>
                      </button>
                    );
                  })}

                  {activeFinDepts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowFinDeptBreakdown((prev) => !prev)}
                      className={`ml-auto inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        showFinDeptBreakdown
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {showFinDeptBreakdown ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {showFinDeptBreakdown
                          ? 'Ascunde editare pe departamente'
                          : 'Editează defalcat pe departamente'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Month Multi-Select Strip */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
                    <Calendar className="h-3.5 w-3.5 text-slate-400" />
                    Luni (selecție multiplă):
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleFinMonth('ALL')}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      isFinAllMonths
                        ? 'bg-slate-900 text-white font-semibold shadow-2xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Toate lunile ({monthlyFinancialOverview.availableFinMonthChips.length})
                  </button>
                  {monthlyFinancialOverview.availableFinMonthChips.map((m) => {
                    const checked = !isFinAllMonths && selectedFinMonths.includes(m.monthKey);
                    return (
                      <button
                        key={m.monthKey}
                        type="button"
                        onClick={() => handleToggleFinMonth(m.monthKey)}
                        title={
                          checked
                            ? `Debifează ${m.label}`
                            : `Include ${m.label} în selecție`
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
                          checked
                            ? 'bg-emerald-700 text-white font-semibold shadow-2xs'
                            : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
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
              </div>

              {/* Financial KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 border-b border-slate-100 bg-slate-50/40">
                <div className="p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">
                    Total Venituri ({isFinAllDepts ? 'TOTAL' : activeFinDepts.join(' + ')})
                  </div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-emerald-700 tabular-nums">
                    {Math.round(monthlyFinancialOverview.totalRevenueEur).toLocaleString('ro-RO')} €
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">
                    Total Cheltuieli ({isFinAllMonths ? 'Toate lunile' : `${monthlyFinancialOverview.rows.length} luni`})
                  </div>
                  <div className="mt-1 font-mono-num text-lg font-bold text-rose-700 tabular-nums">
                    {Math.round(monthlyFinancialOverview.totalExpenseEur).toLocaleString('ro-RO')} €
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Profit / Pierdere Netă</div>
                  <div
                    className={`mt-1 font-mono-num text-lg font-bold tabular-nums ${
                      monthlyFinancialOverview.totalProfitEur >= 0
                        ? 'text-slate-900'
                        : 'text-red-700'
                    }`}
                  >
                    {monthlyFinancialOverview.totalProfitEur >= 0 ? '+' : ''}
                    {Math.round(monthlyFinancialOverview.totalProfitEur).toLocaleString('ro-RO')} €
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">Marjă Netă Medie</div>
                  <div
                    className={`mt-1 font-mono-num text-lg font-bold tabular-nums ${
                      monthlyFinancialOverview.avgMarginPct >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {fmtRo(monthlyFinancialOverview.avgMarginPct, 1)}%
                  </div>
                </div>
              </div>

              {/* Selected Departments Summary Strip (when >1 department selected) */}
              {activeFinDepts.length > 1 && (
                <div className="border-b border-slate-100 px-4 py-3 bg-white">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      Sumar pe Departamente Selectate ({isFinAllMonths ? 'Toate lunile' : `${monthlyFinancialOverview.rows.length} luni`})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Click pe un departament pentru editare directă
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
                    {monthlyFinancialOverview.deptSummaries.map((ds) => (
                      <button
                        key={ds.dept}
                        type="button"
                        onClick={() => setSelectedFinDepts([ds.dept])}
                        className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-2.5 text-left hover:border-emerald-300 hover:bg-emerald-50/30 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 truncate">{ds.dept}</span>
                          <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-600">
                            {ds.monthsCompleted} L
                          </span>
                        </div>
                        <div className="mt-1.5 grid grid-cols-3 gap-1 font-mono-num text-[11px] tabular-nums">
                          <div>
                            <div className="text-[9px] font-sans text-slate-400">Venit</div>
                            <div className="font-semibold text-emerald-700">
                              {Math.round(ds.revenueEur).toLocaleString('ro-RO')}€
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] font-sans text-slate-400">Chelt.</div>
                            <div className="font-semibold text-rose-700">
                              {Math.round(ds.expenseEur).toLocaleString('ro-RO')}€
                            </div>
                          </div>
                          <div>
                            <div className="text-[9px] font-sans text-slate-400">Profit</div>
                            <div
                              className={`font-bold ${
                                ds.profitEur >= 0 ? 'text-slate-900' : 'text-red-700'
                              }`}
                            >
                              {ds.profitEur >= 0 ? '+' : ''}
                              {Math.round(ds.profitEur).toLocaleString('ro-RO')}€
                            </div>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Revenue vs Expense Chart when data exists */}
              {monthlyFinancialOverview.enteredCount > 0 && (
                <div className="p-4 border-b border-slate-100">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-700" />
                    <span>
                      Grafic Venit vs. Cheltuială &amp; Profit Lunar (€) —{' '}
                      {isFinAllDepts ? 'TOTAL' : activeFinDepts.join(' + ')}
                    </span>
                  </div>
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={monthlyFinancialOverview.rows.filter((r) => r.hasAnyValue)}
                        margin={{ top: 8, right: 16, left: 8, bottom: 4 }}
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
                          tickFormatter={(v: number) => `${Math.round(v / 1000).toLocaleString('ro-RO')}k €`}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(value: unknown, name: unknown) => {
                            const num = typeof value === 'number' ? value : Number(value);
                            return [
                              Number.isFinite(num)
                                ? `${Math.round(num).toLocaleString('ro-RO')} €`
                                : '—',
                              String(name || ''),
                            ];
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                        <Bar
                          dataKey="revChart"
                          name="Venit (€)"
                          fill="#059669"
                          radius={[4, 4, 0, 0]}
                          barSize={22}
                          isAnimationActive={false}
                        />
                        <Bar
                          dataKey="expChart"
                          name="Cheltuială (€)"
                          fill="#e11d48"
                          radius={[4, 4, 0, 0]}
                          barSize={22}
                          isAnimationActive={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="profitChart"
                          name="Profit Net (€)"
                          stroke="#0f172a"
                          strokeWidth={2.5}
                          dot={{ r: 4, fill: '#0f172a', strokeWidth: 1.5, stroke: '#ffffff' }}
                          isAnimationActive={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Editable Monthly Financial Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Lună / Dept.</th>
                      <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Cost Calc. Flotă</th>
                      <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap text-emerald-800">
                        Venit (€)
                      </th>
                      <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap text-rose-800">
                        Cheltuială (€)
                      </th>
                      <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">
                        Profit / Pierdere (€)
                      </th>
                      <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Marjă %</th>
                      <th className="px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Venit / Chelt. KM</th>
                      <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap">Notă</th>
                      <th data-pdf-hide="true" className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">
                        Acțiuni
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyFinancialOverview.rows.map((row) => {
                      const singleDeptTarget = activeFinDepts.length === 1 ? activeFinDepts[0] : null;
                      const isRowExpanded =
                        activeFinDepts.length > 1 &&
                        (showFinDeptBreakdown || Boolean(expandedFinMonths[row.monthKey]));

                      return (
                        <React.Fragment key={row.monthKey}>
                          <tr
                            className={`transition-colors ${
                              activeFinDepts.length > 1
                                ? 'bg-slate-50/40 hover:bg-slate-100/60'
                                : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="px-3.5 py-2.5 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {activeFinDepts.length > 1 && (
                                  <button
                                    type="button"
                                    data-pdf-hide="true"
                                    onClick={() =>
                                      setExpandedFinMonths((prev) => ({
                                        ...prev,
                                        [row.monthKey]: !(showFinDeptBreakdown || prev[row.monthKey]),
                                      }))
                                    }
                                    title="Arată / ascunde editarea pe fiecare departament"
                                    className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                                  >
                                    {isRowExpanded ? (
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}
                                <div>
                                  <div className="font-semibold text-slate-900">{row.label}</div>
                                  <div className="text-[10px] text-slate-400 font-mono-num">
                                    {row.totalKm > 0
                                      ? `${row.totalKm.toLocaleString('ro-RO')} km`
                                      : row.monthKey}
                                    {activeFinDepts.length > 1 && (
                                      <span className="ml-1.5 font-sans text-slate-500">
                                        · {isFinAllDepts ? 'TOTAL' : activeFinDepts.join(' + ')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 text-right whitespace-nowrap font-mono-num tabular-nums">
                              {row.calculatedFleetCostEur != null ? (
                                <div className="flex flex-col items-end gap-0.5">
                                  <span className="text-slate-700">
                                    {Math.round(row.calculatedFleetCostEur).toLocaleString('ro-RO')} €
                                  </span>
                                  {singleDeptTarget && (
                                    <button
                                      type="button"
                                      data-pdf-hide="true"
                                      onClick={() =>
                                        updateMonthlyFinancialEntry(
                                          row.monthKey,
                                          { expenseEur: Math.round(row.calculatedFleetCostEur || 0) },
                                          singleDeptTarget
                                        )
                                      }
                                      title={`Copiază cheltuiala calculată (${singleDeptTarget}) în Cheltuială Lunară`}
                                      className="text-[10px] font-sans font-semibold text-indigo-700 hover:underline"
                                    >
                                      Preia cost
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-right whitespace-nowrap font-mono-num tabular-nums">
                              {singleDeptTarget ? (
                                <OptionalEuroInput
                                  ariaLabel={`Venit lunar ${singleDeptTarget} ${row.label}`}
                                  value={row.revenueEur}
                                  accentClass="focus:border-emerald-700"
                                  onChange={(v) =>
                                    updateMonthlyFinancialEntry(
                                      row.monthKey,
                                      { revenueEur: v },
                                      singleDeptTarget
                                    )
                                  }
                                />
                              ) : (
                                <span className="font-bold text-emerald-700">
                                  {row.revenueEur !== undefined
                                    ? `${Math.round(row.revenueEur).toLocaleString('ro-RO')} €`
                                    : '—'}
                                </span>
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-right whitespace-nowrap font-mono-num tabular-nums">
                              {singleDeptTarget ? (
                                <OptionalEuroInput
                                  ariaLabel={`Cheltuială lunară ${singleDeptTarget} ${row.label}`}
                                  value={row.expenseEur}
                                  accentClass="focus:border-rose-600"
                                  onChange={(v) =>
                                    updateMonthlyFinancialEntry(
                                      row.monthKey,
                                      { expenseEur: v },
                                      singleDeptTarget
                                    )
                                  }
                                />
                              ) : (
                                <span className="font-bold text-rose-700">
                                  {row.expenseEur !== undefined
                                    ? `${Math.round(row.expenseEur).toLocaleString('ro-RO')} €`
                                    : '—'}
                                </span>
                              )}
                            </td>
                            <td
                              className={`px-2.5 py-2.5 text-right font-mono-num font-bold whitespace-nowrap tabular-nums ${
                                !row.hasAnyValue
                                  ? 'text-slate-300'
                                  : row.profitEur >= 0
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                              }`}
                            >
                              {row.hasAnyValue
                                ? `${row.profitEur >= 0 ? '+' : ''}${Math.round(row.profitEur).toLocaleString('ro-RO')} €`
                                : '—'}
                            </td>
                            <td
                              className={`px-2.5 py-2.5 text-right font-mono-num font-semibold whitespace-nowrap tabular-nums ${
                                !row.hasAnyValue
                                  ? 'text-slate-300'
                                  : row.marginPct >= 0
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                              }`}
                            >
                              {row.hasAnyValue ? `${fmtRo(row.marginPct, 1)}%` : '—'}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono-num text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                              {row.revenuePerKm !== null || row.expensePerKm !== null ? (
                                <div>
                                  <span className="text-emerald-700 font-semibold">
                                    {row.revenuePerKm !== null ? `${fmtRo(row.revenuePerKm, 2)}€` : '—'}
                                  </span>
                                  <span className="text-slate-300 mx-1">/</span>
                                  <span className="text-rose-700 font-semibold">
                                    {row.expensePerKm !== null ? `${fmtRo(row.expensePerKm, 2)}€` : '—'}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 whitespace-nowrap">
                              {singleDeptTarget ? (
                                <input
                                  type="text"
                                  aria-label={`Notă financiară ${singleDeptTarget} ${row.label}`}
                                  value={row.note}
                                  placeholder="Observații..."
                                  onChange={(e) =>
                                    updateMonthlyFinancialEntry(
                                      row.monthKey,
                                      { note: e.target.value },
                                      singleDeptTarget
                                    )
                                  }
                                  className="w-36 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px] text-slate-800 placeholder:text-slate-300 focus:border-slate-500 focus:bg-white focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  data-pdf-hide="true"
                                  onClick={() =>
                                    setExpandedFinMonths((prev) => ({
                                      ...prev,
                                      [row.monthKey]: !isRowExpanded,
                                    }))
                                  }
                                  className="text-[11px] font-semibold text-indigo-700 hover:underline"
                                >
                                  {isRowExpanded ? 'Restrânge dept.' : `Editează (${activeFinDepts.length} dept.)`}
                                </button>
                              )}
                            </td>
                            <td data-pdf-hide="true" className="px-3 py-2.5 text-right whitespace-nowrap">
                              {singleDeptTarget && (row.hasAnyValue || row.note) ? (
                                <button
                                  type="button"
                                  onClick={() => resetMonthlyFinancialEntry(row.monthKey, singleDeptTarget)}
                                  title={`Șterge venitul și cheltuiala (${singleDeptTarget}) pentru ${row.label}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>Șterge</span>
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-300">—</span>
                              )}
                            </td>
                          </tr>

                          {/* Expanded Per-Department Editable Sub-Rows */}
                          {isRowExpanded &&
                            row.deptBreakdown.map((dItem) => (
                              <tr
                                key={`${row.monthKey}::${dItem.dept}`}
                                className="bg-white hover:bg-emerald-50/20 border-l-2 border-l-indigo-300"
                              >
                                <td className="pl-9 pr-3.5 py-2 whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-800">{dItem.dept}</span>
                                    {dItem.totalKm > 0 && (
                                      <span className="text-[10px] font-mono-num text-slate-400">
                                        ({dItem.totalKm.toLocaleString('ro-RO')} km)
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-2.5 py-2 text-right whitespace-nowrap font-mono-num tabular-nums">
                                  {dItem.calculatedFleetCostEur != null ? (
                                    <div className="flex items-center justify-end gap-1.5">
                                      <span className="text-[11px] text-slate-500">
                                        {Math.round(dItem.calculatedFleetCostEur).toLocaleString('ro-RO')} €
                                      </span>
                                      <button
                                        type="button"
                                        data-pdf-hide="true"
                                        onClick={() =>
                                          updateMonthlyFinancialEntry(
                                            row.monthKey,
                                            { expenseEur: Math.round(dItem.calculatedFleetCostEur || 0) },
                                            dItem.dept
                                          )
                                        }
                                        className="text-[10px] font-sans font-semibold text-indigo-700 hover:underline"
                                      >
                                        Preia
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                  <OptionalEuroInput
                                    ariaLabel={`Venit ${dItem.dept} ${row.label}`}
                                    value={dItem.revenueEur}
                                    accentClass="focus:border-emerald-700"
                                    onChange={(v) =>
                                      updateMonthlyFinancialEntry(
                                        row.monthKey,
                                        { revenueEur: v },
                                        dItem.dept
                                      )
                                    }
                                  />
                                </td>
                                <td className="px-2.5 py-2 text-right whitespace-nowrap">
                                  <OptionalEuroInput
                                    ariaLabel={`Cheltuială ${dItem.dept} ${row.label}`}
                                    value={dItem.expenseEur}
                                    accentClass="focus:border-rose-600"
                                    onChange={(v) =>
                                      updateMonthlyFinancialEntry(
                                        row.monthKey,
                                        { expenseEur: v },
                                        dItem.dept
                                      )
                                    }
                                  />
                                </td>
                                <td
                                  className={`px-2.5 py-2 text-right font-mono-num font-semibold whitespace-nowrap tabular-nums ${
                                    !dItem.hasAnyValue
                                      ? 'text-slate-300'
                                      : dItem.profitEur >= 0
                                        ? 'text-emerald-700'
                                        : 'text-red-700'
                                  }`}
                                >
                                  {dItem.hasAnyValue
                                    ? `${dItem.profitEur >= 0 ? '+' : ''}${Math.round(dItem.profitEur).toLocaleString('ro-RO')} €`
                                    : '—'}
                                </td>
                                <td
                                  className={`px-2.5 py-2 text-right font-mono-num whitespace-nowrap tabular-nums ${
                                    !dItem.hasAnyValue
                                      ? 'text-slate-300'
                                      : dItem.marginPct >= 0
                                        ? 'text-emerald-700'
                                        : 'text-red-700'
                                  }`}
                                >
                                  {dItem.hasAnyValue ? `${fmtRo(dItem.marginPct, 1)}%` : '—'}
                                </td>
                                <td className="px-2.5 py-2 text-right font-mono-num text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                                  {dItem.revenuePerKm !== null || dItem.expensePerKm !== null ? (
                                    <div>
                                      <span className="text-emerald-700">
                                        {dItem.revenuePerKm !== null ? `${fmtRo(dItem.revenuePerKm, 2)}€` : '—'}
                                      </span>
                                      <span className="text-slate-300 mx-1">/</span>
                                      <span className="text-rose-700">
                                        {dItem.expensePerKm !== null ? `${fmtRo(dItem.expensePerKm, 2)}€` : '—'}
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-2.5 py-2 whitespace-nowrap">
                                  <input
                                    type="text"
                                    aria-label={`Notă ${dItem.dept} ${row.label}`}
                                    value={dItem.note}
                                    placeholder="Observații..."
                                    onChange={(e) =>
                                      updateMonthlyFinancialEntry(
                                        row.monthKey,
                                        { note: e.target.value },
                                        dItem.dept
                                      )
                                    }
                                    className="w-36 rounded-lg border border-slate-200 bg-slate-50/70 px-2 py-1 text-[11px] text-slate-800 placeholder:text-slate-300 focus:border-slate-500 focus:bg-white focus:outline-none"
                                  />
                                </td>
                                <td data-pdf-hide="true" className="px-3 py-2 text-right whitespace-nowrap">
                                  {dItem.hasAnyValue || dItem.note ? (
                                    <button
                                      type="button"
                                      onClick={() => resetMonthlyFinancialEntry(row.monthKey, dItem.dept)}
                                      title={`Șterge ${dItem.dept} (${row.label})`}
                                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      <span>Șterge</span>
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-slate-300">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-900 text-white font-mono-num">
                    <tr>
                      <td className="px-3.5 py-2.5 font-sans font-bold whitespace-nowrap">
                        TOTAL ({monthlyFinancialOverview.enteredCount} / {monthlyFinancialOverview.rows.length} L)
                      </td>
                      <td className="px-2.5 py-2.5 text-right text-slate-300 whitespace-nowrap tabular-nums">
                        —
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-bold text-emerald-300 whitespace-nowrap tabular-nums">
                        {Math.round(monthlyFinancialOverview.totalRevenueEur).toLocaleString('ro-RO')} €
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-bold text-rose-300 whitespace-nowrap tabular-nums">
                        {Math.round(monthlyFinancialOverview.totalExpenseEur).toLocaleString('ro-RO')} €
                      </td>
                      <td
                        className={`px-2.5 py-2.5 text-right font-bold whitespace-nowrap tabular-nums ${
                          monthlyFinancialOverview.totalProfitEur >= 0
                            ? 'text-emerald-300'
                            : 'text-red-300'
                        }`}
                      >
                        {monthlyFinancialOverview.totalProfitEur >= 0 ? '+' : ''}
                        {Math.round(monthlyFinancialOverview.totalProfitEur).toLocaleString('ro-RO')} €
                      </td>
                      <td
                        className={`px-2.5 py-2.5 text-right font-bold whitespace-nowrap tabular-nums ${
                          monthlyFinancialOverview.avgMarginPct >= 0
                            ? 'text-emerald-300'
                            : 'text-red-300'
                        }`}
                      >
                        {fmtRo(monthlyFinancialOverview.avgMarginPct, 1)}%
                      </td>
                      <td colSpan={2} className="px-2.5 py-2.5" />
                      <td data-pdf-hide="true" className="px-3 py-2.5" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          </div>
    </div>
  );
};

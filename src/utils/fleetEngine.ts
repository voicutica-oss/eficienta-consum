import * as XLSX from 'xlsx';
import {
  Analiza2Pair,
  Analiza2RowItem,
  AnalizaDeptRow,
  AnalysisSettings,
  AnnualDeptMetrics,
  AnnualMonthPoint,
  AnnualReportData,
  AnnualTopDriverItem,
  AnnualTopDriversResult,
  AnnualTopDriverTruckRef,
  AppStorageState,
  CompResult,
  ComputedVolvoRow,
  DetectedWorkbookSheets,
  DriverDeptChangePrompt,
  DriverDeptHistoryMap,
  DriverDeptMap,
  DriverDiffItem,
  DriverEvolutionSummary,
  DriverMonthlyPoint,
  ExcludedDriverMap,
  FleetTruckMap,
  FleetTruckMeta,
  GitsRecord,
  ImportDiffPreview,
  LiquidatedDriverMap,
  MonthlyTrendPoint,
  MonthlyTruckCountRow,
  NormRulesConfig,
  PendingImportTarget,
  RowStatus,
  SecuritySettings,
  TruckDiffItem,
  UnregisteredDriverSuggestion,
  ValidationIssues,
  VolvoRawRow,
} from '../types/fleet';
import { sanitizeMonthlyFinancials, sanitizeMonthlyFuelPrices } from './fuelPrices';

export const STORAGE_KEY = 'consumflota';
export const LEGACY_STORAGE_KEY = 'cons';
export const NORM_RULES_STORAGE_KEY = 'consumflota_norm_rules_v1';
export const SETTINGS_STORAGE_KEY = 'consumflota_settings_v2';
export const SECURITY_SETTINGS_KEY = 'consumflota_security_v1';
export const DEFAULT_SETTINGS: AnalysisSettings = {
  tonnageCoeff: 0.5,
  overLimitThreshold: 1.0,
  minKmScor: 500,
  minKmAnaliza2: 10000,
  comunitateMinDays: 7,
  disableComunitateDurationRule: false,
};
export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  pin: '1234',
  twoFactorCode: '998877',
  totpSecret: 'JBSWY3DPEHPK3PXP',
  totpEnabled: true,
  lockEnabled: true,
  autoLockMinutes: 15,
  privacyModeActive: false,
  codeProtectionEnabled: true,
  codeProtectionPassword: 'DMY2026!',
};

export const DEFAULT_DEPARTMENTS = ['EXTERN', 'INTERN', 'COMUNITATE'] as const;
export const EXCLUSION_DEPARTMENT = 'EXCLUS';

const DEPT_NORM_CACHE = new Map<string, string>();
const DEPT_CLEAN_CACHE = new Map<string, string>();
const AUTO_EXCL_DEPT_CACHE = new Map<string, boolean>();
const NON_OP_DEPT_CACHE = new Map<string, boolean>();
const DEPT_CACHE_LIMIT = 2048;

export function normalizeDeptName(raw: unknown): string {
  if (raw == null || raw === '') return '';
  const key = typeof raw === 'string' ? raw : String(raw);
  const cached = DEPT_NORM_CACHE.get(key);
  if (cached !== undefined) return cached;
  const res = key.trim().replace(/\s+/g, ' ').toUpperCase();
  if (DEPT_NORM_CACHE.size >= DEPT_CACHE_LIMIT) DEPT_NORM_CACHE.clear();
  DEPT_NORM_CACHE.set(key, res);
  return res;
}

function cleanDeptTokenForMatch(raw: unknown): string {
  if (raw == null || raw === '') return '';
  const d = normalizeDeptName(raw);
  if (!d) return '';
  const cached = DEPT_CLEAN_CACHE.get(d);
  if (cached !== undefined) return cached;
  const res = d
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, '')
    .trim();
  if (DEPT_CLEAN_CACHE.size >= DEPT_CACHE_LIMIT) DEPT_CLEAN_CACHE.clear();
  DEPT_CLEAN_CACHE.set(d, res);
  return res;
}

export function isAutoExclusionDept(raw: unknown): boolean {
  const clean = cleanDeptTokenForMatch(raw);
  if (!clean) return false;
  const cached = AUTO_EXCL_DEPT_CACHE.get(clean);
  if (cached !== undefined) return cached;
  let res = false;
  if (
    clean === 'EXCLUS' ||
    clean === 'EXCLUS DIN CALCUL' ||
    clean === 'EXCLUSI' ||
    clean === 'EXCLUSE' ||
    clean === 'PARCARE' ||
    clean === 'IN PARCARE' ||
    clean === 'PE PARCARE' ||
    clean === 'VANDUT' ||
    clean === 'VANDUTA' ||
    clean === 'VANDUTE' ||
    clean === 'VANDUTI' ||
    clean === 'INACTIV' ||
    clean === 'INACTIVA' ||
    clean === 'INACTIVI' ||
    clean === 'CONCEDIU'
  ) {
    res = true;
  } else {
    const spaced = clean.replace(/[_-]+/g, ' ');
    res = /\b(BASCUL|BASCULA|BASCULE|BASCULANTA|BASCULANTE|BASCU|CISTERNA|CISTERNE|STAFF|BUS|BUSURI|AUTOBUZ|AUTOBUZE|MICROBUZ|MICROBUZE)\b/i.test(
      spaced
    );
  }
  if (AUTO_EXCL_DEPT_CACHE.size >= DEPT_CACHE_LIMIT) AUTO_EXCL_DEPT_CACHE.clear();
  AUTO_EXCL_DEPT_CACHE.set(clean, res);
  return res;
}

export function isNonOperationalDept(raw: unknown): boolean {
  const clean = cleanDeptTokenForMatch(raw);
  if (!clean) return true;
  const cached = NON_OP_DEPT_CACHE.get(clean);
  if (cached !== undefined) return cached;
  const res =
    isAutoExclusionDept(clean) ||
    clean === 'N/A' ||
    clean === 'NA' ||
    clean === 'N A' ||
    clean === '-' ||
    clean === '—' ||
    clean === 'ALT_CONSUM' ||
    clean === 'ALT CONSUM';
  if (NON_OP_DEPT_CACHE.size >= DEPT_CACHE_LIMIT) NON_OP_DEPT_CACHE.clear();
  NON_OP_DEPT_CACHE.set(clean, res);
  return res;
}

export function getAllDepartments(
  state: Pick<AppStorageState, 'customDepartments' | 'fleet' | 'dept'>
): string[] {
  const seen = new Set<string>(DEFAULT_DEPARTMENTS);
  const customSet = new Set<string>();

  const addCustom = (raw: unknown) => {
    const d = normalizeDeptName(raw);
    if (!d || seen.has(d) || isNonOperationalDept(d)) return;
    customSet.add(d);
  };

  for (const d of state.customDepartments || []) {
    addCustom(d);
  }
  for (const meta of Object.values(state.fleet || {})) {
    if (meta?.d) addCustom(meta.d);
  }
  for (const val of Object.values(state.dept || {})) {
    if (val) addCustom(val);
  }

  return [...DEFAULT_DEPARTMENTS, ...Array.from(customSet).sort((a, b) => a.localeCompare(b))];
}

export function isDeptIncludedInCharts(
  dept: string,
  chartDepts?: Record<string, boolean>
): boolean {
  const clean = normalizeDeptName(dept);
  if (!clean || isNonOperationalDept(clean)) return false;
  if (chartDepts && Object.prototype.hasOwnProperty.call(chartDepts, clean)) {
    return Boolean(chartDepts[clean]);
  }
  return (DEFAULT_DEPARTMENTS as readonly string[]).includes(clean);
}

export const NORM_RULE_DEPTS = ['EXTERN', 'INTERN', 'ALT_CONSUM'] as const;

export const NORM_RULE_DEPT_LABELS: Record<string, string> = {
  EXTERN: 'EXTERN',
  INTERN: 'INTERN',
  ALT_CONSUM: 'ALT CONSUM',
};

export function getNormRuleDeptLabel(dept: string): string {
  return NORM_RULE_DEPT_LABELS[dept] || dept;
}

export const DEFAULT_NORM_RULES: NormRulesConfig = {
  years: [2027, 2026, 2025, 2024, 2023, 2022, 2021],
  rules: {
    '2026|EXTERN': 17.5,
  },
  autoApply: true,
};

export function getNormRuleKey(
  year: number | null | undefined,
  dept: string | undefined,
  altConsum?: boolean
): string | null {
  if (year == null || !Number.isFinite(year)) return null;
  if (altConsum) {
    return `${Math.round(year)}|ALT_CONSUM`;
  }
  const d = (dept || '').trim().toUpperCase();
  if (!d) return null;
  const normalizedDept =
    d === 'COMUNITATE' || d === 'ALT CONSUM' || d === 'ALT' ? 'ALT_CONSUM' : d;
  return `${Math.round(year)}|${normalizedDept}`;
}

export function resolveAutoNormForTruck(
  year: number | null | undefined,
  dept: string | undefined,
  config?: NormRulesConfig,
  altConsum?: boolean
): number | null {
  if (!config || year == null || !Number.isFinite(year)) return null;
  const key = getNormRuleKey(year, dept, altConsum);
  if (!key) return null;
  let val = config.rules[key];
  if ((val == null || val <= 0) && key.endsWith('|ALT_CONSUM')) {
    val = config.rules[`${Math.round(year)}|COMUNITATE`];
  }
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : null;
}

export function applyNormRulesToFleet(
  fleet: FleetTruckMap,
  config: NormRulesConfig,
  mode: 'missing_only' | 'overwrite_matching'
): { fleet: FleetTruckMap; updatedCount: number } {
  const next: FleetTruckMap = { ...fleet };
  let updatedCount = 0;
  for (const [pl, meta] of Object.entries(next)) {
    if (!meta || meta.vanduta || meta.exclusDinCalcul || isAutoExclusionDept(meta.d)) continue;
    const ruleVal = resolveAutoNormForTruck(meta.y, meta.d, config, meta.altConsum);
    if (ruleVal == null) continue;
    if (mode === 'missing_only' && meta.n != null && meta.n > 0) continue;
    if (meta.n !== ruleVal) {
      next[pl] = { ...meta, n: ruleVal };
      updatedCount++;
    }
  }
  return { fleet: next, updatedCount };
}

export function syncCustomDepartmentsFromFleet(
  fleet: FleetTruckMap,
  existingCustom: string[] = []
): string[] {
  const defaultSet = new Set<string>(DEFAULT_DEPARTMENTS);
  const customSet = new Set<string>();
  for (const d of existingCustom) {
    const clean = normalizeDeptName(d);
    if (clean && !defaultSet.has(clean) && !isNonOperationalDept(clean)) {
      customSet.add(clean);
    }
  }
  for (const meta of Object.values(fleet || {})) {
    const clean = normalizeDeptName(meta?.d);
    if (clean && !defaultSet.has(clean) && !isNonOperationalDept(clean)) {
      customSet.add(clean);
    }
  }
  return Array.from(customSet).sort((a, b) => a.localeCompare(b));
}

export function deriveNormRulesFromFleet(
  fleet: FleetTruckMap,
  existingConfig?: NormRulesConfig,
  mode: 'missing_only' | 'overwrite_from_fleet' = 'missing_only'
): {
  normRules: NormRulesConfig;
  updatedRulesCount: number;
  addedYearsCount: number;
} {
  const baseYears = existingConfig?.years || DEFAULT_NORM_RULES.years;
  const baseRules = { ...(existingConfig?.rules || DEFAULT_NORM_RULES.rules) };
  const autoApply = existingConfig?.autoApply ?? true;

  const yearSet = new Set<number>(
    baseYears.filter((y) => typeof y === 'number' && Number.isFinite(y))
  );
  const countsByKey = new Map<string, Map<number, number>>();

  for (const meta of Object.values(fleet || {})) {
    if (!meta || meta.vanduta || meta.exclusDinCalcul || isAutoExclusionDept(meta.d)) {
      continue;
    }
    if (meta.y != null && Number.isFinite(meta.y)) {
      yearSet.add(Math.round(meta.y));
    }
    if (meta.n == null || !Number.isFinite(meta.n) || meta.n <= 0) continue;
    const key = getNormRuleKey(meta.y, meta.d, meta.altConsum);
    if (!key) continue;

    const roundedN = Math.round(meta.n * 100) / 100;
    let freqMap = countsByKey.get(key);
    if (!freqMap) {
      freqMap = new Map<number, number>();
      countsByKey.set(key, freqMap);
    }
    freqMap.set(roundedN, (freqMap.get(roundedN) || 0) + 1);
  }

  let updatedRulesCount = 0;
  for (const [key, freqMap] of countsByKey.entries()) {
    let bestVal: number | null = null;
    let bestCount = -1;
    for (const [val, count] of freqMap.entries()) {
      if (count > bestCount || (count === bestCount && bestVal !== null && val < bestVal)) {
        bestVal = val;
        bestCount = count;
      }
    }
    if (bestVal == null || bestVal <= 0) continue;

    const existingVal = baseRules[key];
    const hasExisting = typeof existingVal === 'number' && Number.isFinite(existingVal) && existingVal > 0;
    if (mode === 'missing_only' && hasExisting) continue;
    if (baseRules[key] !== bestVal) {
      baseRules[key] = bestVal;
      updatedRulesCount++;
    }
  }

  const nextYears = Array.from(yearSet).sort((a, b) => b - a);
  const addedYearsCount = Math.max(0, nextYears.length - baseYears.length);

  return {
    normRules: {
      years: nextYears,
      rules: baseRules,
      autoApply,
    },
    updatedRulesCount,
    addedYearsCount,
  };
}

export function filterExcludedSoldTrucks(state: AppStorageState): AppStorageState {
  const excludedPlates = new Set<string>();
  for (const [pl, meta] of Object.entries(state.fleet)) {
    if (meta?.exclusDinCalcul || isAutoExclusionDept(meta?.d)) {
      excludedPlates.add(pl);
    }
  }
  const excludedDrivers: ExcludedDriverMap = { ...(state.excludedDrivers || {}) };
  for (const [dr, dep] of Object.entries(state.dept || {})) {
    if (isAutoExclusionDept(dep)) {
      excludedDrivers[dr] = true;
    }
  }
  let hasExcludedDrivers = false;
  for (const k in excludedDrivers) {
    if (excludedDrivers[k]) {
      hasExcludedDrivers = true;
      break;
    }
  }

  if (excludedPlates.size === 0 && !hasExcludedDrivers) return state;

  return {
    ...state,
    gits: state.gits.filter((g) => {
      if (excludedPlates.size > 0 && excludedPlates.has(plate(g.a))) return false;
      if (g.calcDept && isAutoExclusionDept(g.calcDept)) return false;
      if (hasExcludedDrivers) {
        const drB = norm(g.b);
        if (drB && excludedDrivers[drB]) return false;
        if (!drB && g.c && excludedDrivers[norm(g.c)]) return false;
      }
      return true;
    }),
    volvo: state.volvo.filter((v) => {
      if (excludedPlates.size > 0 && excludedPlates.has(plate(v.c))) return false;
      if (hasExcludedDrivers && excludedDrivers[norm(swap(v.b))]) return false;
      return true;
    }),
  };
}

export function getDemoStorageState(): AppStorageState {
  return {
    gits: [
      { a: 'B-901-FCT', b: 'Ion Popescu (Fictiv)', c: '', dp: '03.06.2026', ds: '12.06.2026', km: 5100, l: 1450, full: 28.4, emp: 21.5, t: 14.0 },
      { a: 'CJ-802-FCT', b: 'Gheorghe Munteanu (Fictiv)', c: '', dp: '05.06.2026', ds: '14.06.2026', km: 5800, l: 1610, full: 27.8, emp: 20.9, t: 13.7 },
      { a: 'TM-703-FCT', b: 'Alexandru Popa (Fictiv)', c: '', dp: '01.06.2026', ds: '24.06.2026', km: 10800, l: 3060, full: 28.3, emp: 21.6, t: 14.6 },
      { a: 'IF-604-FCT', b: 'Marius Dumitrescu (Fictiv)', c: '', dp: '04.06.2026', ds: '08.06.2026', km: 2200, l: 690, full: 31.4, emp: 24.9, t: 12.9 },
      { a: 'BV-505-FCT', b: 'Dan Stoica (Fictiv)', c: '', dp: '07.06.2026', ds: '15.06.2026', km: 5400, l: 1620, full: 30.0, emp: 23.6, t: 14.1 },
      { a: 'B-901-FCT', b: 'Ion Popescu (Fictiv)', c: '', dp: '03.07.2026', ds: '12.07.2026', km: 5600, l: 1560, full: 27.9, emp: 21.1, t: 14.1 },
      { a: 'CJ-802-FCT', b: 'Gheorghe Munteanu (Fictiv)', c: '', dp: '04.07.2026', ds: '13.07.2026', km: 6000, l: 1630, full: 27.2, emp: 20.4, t: 13.4 },
      { a: 'TM-703-FCT', b: 'Alexandru Popa (Fictiv)', c: '', dp: '02.07.2026', ds: '25.07.2026', km: 11000, l: 3080, full: 28.0, emp: 21.3, t: 14.5 },
      { a: 'IF-604-FCT', b: 'Marius Dumitrescu (Fictiv)', c: '', dp: '06.07.2026', ds: '10.07.2026', km: 2500, l: 775, full: 31.0, emp: 24.6, t: 12.8 },
      { a: 'BV-505-FCT', b: 'Dan Stoica (Fictiv)', c: '', dp: '08.07.2026', ds: '16.07.2026', km: 5700, l: 1690, full: 29.6, emp: 23.3, t: 13.8 },
      { a: 'B-901-FCT', b: 'Ion Popescu (Fictiv)', c: '', dp: '02.08.2026', ds: '11.08.2026', km: 5400, l: 1490, full: 27.6, emp: 20.8, t: 14.2 },
      { a: 'CJ-802-FCT', b: 'Gheorghe Munteanu (Fictiv)', c: '', dp: '04.08.2026', ds: '13.08.2026', km: 6100, l: 1640, full: 26.9, emp: 20.1, t: 13.5 },
      { a: 'TM-703-FCT', b: 'Alexandru Popa (Fictiv)', c: '', dp: '01.08.2026', ds: '25.08.2026', km: 11200, l: 3120, full: 27.9, emp: 21.1, t: 14.8 },
      { a: 'IF-604-FCT', b: 'Marius Dumitrescu (Fictiv)', c: '', dp: '05.08.2026', ds: '09.08.2026', km: 2350, l: 720, full: 30.6, emp: 24.3, t: 12.7 },
      { a: 'BV-505-FCT', b: 'Dan Stoica (Fictiv)', c: '', dp: '06.08.2026', ds: '14.08.2026', km: 5600, l: 1645, full: 29.4, emp: 23.0, t: 14.0 },
      { a: 'B-901-FCT', b: 'Ion Popescu (Fictiv)', c: 'Vasile Ionescu (Fictiv)', dp: '02.09.2026', ds: '10.09.2026', km: 5800, l: 1560, full: 26.9, emp: 20.4, t: 13.8 },
      { a: 'CJ-802-FCT', b: 'Gheorghe Munteanu (Fictiv)', c: '', dp: '03.09.2026', ds: '12.09.2026', km: 6400, l: 1710, full: 26.7, emp: 19.9, t: 13.1 },
      { a: 'TM-703-FCT', b: 'Alexandru Popa (Fictiv)', c: '', dp: '01.09.2026', ds: '27.09.2026', km: 11800, l: 3250, full: 27.5, emp: 20.9, t: 14.4 },
      { a: 'IF-604-FCT', b: 'Marius Dumitrescu (Fictiv)', c: '', dp: '05.09.2026', ds: '08.09.2026', km: 2400, l: 740, full: 30.8, emp: 24.5, t: 12.6 },
      { a: 'BV-505-FCT', b: 'Dan Stoica (Fictiv)', c: '', dp: '06.09.2026', ds: '15.09.2026', km: 5900, l: 1740, full: 29.5, emp: 23.1, t: 13.9 },
    ],
    volvo: [
      { b: 'Popescu Ion (Fictiv)', c: 'B-901-FCT', z: 1001, d: 11200, e: 88, f: 11, g: 82, h: 24, i: 27.2, j: 26.1, k: 12, l: 27.1, m: 14, n: 90, o: 14, p: 24 },
      { b: 'Munteanu Gheorghe (Fictiv)', c: 'CJ-802-FCT', z: 1001, d: 12500, e: 91, f: 9, g: 86, h: 26, i: 26.8, j: 25.4, k: 9, l: 26.6, m: 13, n: 93, o: 12, p: 19 },
      { b: 'Popa Alexandru (Fictiv)', c: 'TM-703-FCT', z: 1001, d: 23000, e: 86, f: 12, g: 79, h: 21, i: 27.8, j: 26.8, k: 16, l: 27.7, m: 15, n: 87, o: 24, p: 36 },
      { b: 'Dumitrescu Marius (Fictiv)', c: 'IF-604-FCT', z: 1001, d: 4800, e: 72, f: 14, g: 68, h: 16, i: 30.2, j: 28.9, k: 22, l: 30.4, m: 12, n: 78, o: 19, p: 42 },
      { b: 'Stoica Dan (Fictiv)', c: 'BV-505-FCT', z: 1001, d: 11500, e: 74, f: 16, g: 64, h: 15, i: 29.6, j: 28.4, k: 24, l: 29.5, m: 14, n: 74, o: 28, p: 58 },
    ],
    fleet: {
      'B-901-FCT': { y: 2024, n: 21.0, d: 'EXTERN' },
      'CJ-802-FCT': { y: 2025, n: 20.8, d: 'EXTERN' },
      'TM-703-FCT': { y: 2023, n: 21.2, d: 'EXTERN' },
      'IF-604-FCT': { y: 2022, n: 23.0, d: 'INTERN' },
      'BV-505-FCT': { y: 2024, n: 21.5, d: 'EXTERN' },
    },
    dept: {
      'ION POPESCU (FICTIV)': 'EXTERN',
      'GHEORGHE MUNTEANU (FICTIV)': 'EXTERN',
      'ALEXANDRU POPA (FICTIV)': 'EXTERN',
      'MARIUS DUMITRESCU (FICTIV)': 'INTERN',
      'DAN STOICA (FICTIV)': 'EXTERN',
    },
    liquidatedDrivers: {},
    normRules: DEFAULT_NORM_RULES,
  };
}
export const INITIAL_CSV_URL = '/assets/aistudio/Copie_a_fi_ierului_CONSUM__NOU_5dee1112';

export const GITS_HEADERS: readonly string[] = [
  'Nr inmatriculare',
  'Sofer',
  'Sofer rezerva',
  'Data plecare',
  'Data sosire',
  'KM parcursi',
  'Litri consumati',
  'Consum plin',
  'Consum gol',
  'Tonaj mediu / km',
  'Tara',
];

export const VOLVO_49_HEADERS: readonly string[] = [
  'NUME SOFER',
  'Şoferi',
  'Vehicule',
  'Condus (km)',
  'Control viteză de croazieră (%)',
  'Sarcină motor (%)',
  'Modul de conducere Economie (%)',
  '% distanță în rulare liberă din distanța totală (%)',
  'Medie combustibil la condus (l/100 km)',
  'Medie combustibil control viteză de croazieră (l/100 km)',
  'Mers la ralanti (l)',
  'Medie diesel cu motorul pornit (l/100 km)',
  'Greutate ridicată vehicul (%)',
  'Anticipare și frânare',
  'Total opriri (cantitate)',
  'Total utilizare frâne (cantitate)',
  'LUNA',
  'FRANARI 100/KM',
  'DIFERENTA CONDUS PEDALA SI PILOT',
  'TONAJ MEDIU VOLVO',
  'MEDIA PONDERATA CONSUM NORMAT',
  'CONSUM GOL NORMAT',
  'CONSUM GOL VOLVO',
  'DIFERENTA CONSUM  VOLVO/GITS',
  'AN FABRICARIE',
  'DEPARTAMENT',
  'Ralanti Ponderat',
  'DIFERENTA NORMAT/GITS',
  'Scor General',
  'km gits',
  'Consum plin',
  'Consum gol',
  'litri consumati PLIN gits',
  'LITRI CONSUMATI GOL GITS',
  'Tonaj mediu / km',
  'Economie Ponderata',
  'Anticipare Ponderata',
  'Franari Ponderate',
  'Croaziera Ponderata',
  'Km Ponderati',
  'Loc Clasament',
  'VOLVO  PONDERAT',
  'Km Ponderati gits',
  'GITS  PLIN  PONDERAT',
  'DIFERENTA PONDERATA',
  'DEPARTAMENT SOFER',
  'tonaj ponderat',
  'Scor x KM',
  'loc scor ponderat',
];

export const RANKING_YEARS = [2026, 2025, 2024, 2023, 2022, 2021] as const;

export function colLetter(idx: number): string {
  let t = '';
  let i = idx + 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    t = String.fromCharCode(65 + m) + t;
    i = Math.floor((i - 1) / 26);
  }
  return t;
}

export function parseNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const x = parseFloat(String(v).replace(',', '.').trim());
  return Number.isFinite(x) ? x : null;
}

const NORM_CACHE = new Map<string, string>();
const PLATE_CACHE = new Map<string, string>();
const CACHE_LIMIT = 4096;

export function norm(s: unknown): string {
  if (s === null || s === undefined || s === '') return '';
  const raw = typeof s === 'string' ? s : String(s);
  const cached = NORM_CACHE.get(raw);
  if (cached !== undefined) return cached;
  const res = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s*-\s*/g, '-')
    .replace(/[.\s]+/g, ' ')
    .trim();
  if (NORM_CACHE.size >= CACHE_LIMIT) NORM_CACHE.clear();
  NORM_CACHE.set(raw, res);
  return res;
}

export function plate(s: unknown): string {
  if (s === null || s === undefined || s === '') return '';
  const raw = typeof s === 'string' ? s : String(s);
  const cached = PLATE_CACHE.get(raw);
  if (cached !== undefined) return cached;
  const res = raw.toUpperCase().replace(/\s+/g, '').trim();
  if (PLATE_CACHE.size >= CACHE_LIMIT) PLATE_CACHE.clear();
  PLATE_CACHE.set(raw, res);
  return res;
}

export function swap(b: unknown): string {
  const str = String(b || '').trim();
  const i = str.lastIndexOf(' ');
  return i < 0 ? str : `${str.slice(i + 1)} ${str.slice(0, i)}`;
}

const FMT_RO_CACHE = new Map<number, Intl.NumberFormat>();

export function fmtRo(x: number | null | undefined, decimals = 1): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  let formatter = FMT_RO_CACHE.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat('ro-RO', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    FMT_RO_CACHE.set(decimals, formatter);
  }
  return formatter.format(x);
}

export function fmtCell(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    return (Math.round(v * 100) / 100).toString().replace('.', ',');
  }
  return String(v);
}

function formatGitsDateValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const dd = String(v.getDate()).padStart(2, '0');
    const mm = String(v.getMonth() + 1).padStart(2, '0');
    const yyyy = v.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }
  if (typeof v === 'number' && v >= 25000 && v <= 80000) {
    const utcDays = Math.floor(v - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = d.getUTCFullYear();
      return `${dd}.${mm}.${yyyy}`;
    }
  }
  return String(v).trim();
}

function sumKey<T>(arr: T[], getter: (item: T) => number | null | undefined): number {
  let acc = 0;
  for (const item of arr) {
    acc += getter(item) || 0;
  }
  return acc;
}

interface IndexedGitsRecord {
  rec: GitsRecord;
  normB: string;
  normC: string;
}

function buildGitsPlateIndex(gits: GitsRecord[]): Map<string, IndexedGitsRecord[]> {
  const map = new Map<string, IndexedGitsRecord[]>();
  for (const rec of gits) {
    const pl = plate(rec.a);
    let bucket = map.get(pl);
    if (!bucket) {
      bucket = [];
      map.set(pl, bucket);
    }
    bucket.push({ rec, normB: norm(rec.b), normC: norm(rec.c) });
  }
  return map;
}

export function getGitsTripSignature(g: GitsRecord): string {
  return `${plate(g.a)}|${norm(g.b)}|${g.dp}|${g.ds}|${Math.round((g.km || 0) * 100)}|${Math.round((g.l || 0) * 100)}`;
}

function medianNumber(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  const res = clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  return Math.round(res * 100) / 100;
}

export function lookupNormForDeptOnTruck(
  fl: FleetTruckMeta | undefined,
  targetDept: string,
  normRules?: NormRulesConfig,
  fleet?: FleetTruckMap
): number | null {
  if (!fl || !targetDept) return null;
  const targetClean = normalizeDeptName(targetDept);
  if (!targetClean || isNonOperationalDept(targetClean)) return null;
  const truckDeptClean = normalizeDeptName(fl.d);
  const cfg = normRules || DEFAULT_NORM_RULES;

  // 1. Exact year rule match in NormRules
  if (targetClean === truckDeptClean) {
    const ruleVal = resolveAutoNormForTruck(fl.y, targetClean, cfg, fl.altConsum);
    if (ruleVal != null && ruleVal > 0) return ruleVal;
  } else {
    // When evaluating a different department than the truck's own, don't let fl.altConsum mask targetClean
    const ruleVal = resolveAutoNormForTruck(fl.y, targetClean, cfg, false);
    if (ruleVal != null && ruleVal > 0) return ruleVal;
    if (fl.altConsum && (targetClean === 'ALT_CONSUM' || targetClean === 'COMUNITATE')) {
      const altVal = resolveAutoNormForTruck(fl.y, targetClean, cfg, true);
      if (altVal != null && altVal > 0) return altVal;
    }
  }

  // 2. Truck's own saved norm if targeting its own department
  if (truckDeptClean === targetClean && fl.n != null && Number.isFinite(fl.n) && fl.n > 0) {
    return fl.n;
  }

  // 3. Peer trucks in fleet for targetClean (exact year first, then nearest year)
  if (fleet) {
    const peers: { y: number | null; n: number }[] = [];
    for (const meta of Object.values(fleet)) {
      if (!meta || meta.vanduta || meta.exclusDinCalcul || isAutoExclusionDept(meta.d)) continue;
      if (normalizeDeptName(meta.d) !== targetClean) continue;
      if (meta.n != null && Number.isFinite(meta.n) && meta.n > 0) {
        peers.push({ y: meta.y ?? null, n: meta.n });
      }
    }
    if (peers.length > 0) {
      if (fl.y != null && Number.isFinite(fl.y)) {
        const sameYearVals = peers.filter((p) => p.y === fl.y).map((p) => p.n);
        const exactMedian = medianNumber(sameYearVals);
        if (exactMedian != null) return exactMedian;

        let bestDiff = Infinity;
        let nearestVals: number[] = [];
        for (const p of peers) {
          if (p.y == null || !Number.isFinite(p.y)) continue;
          const diff = Math.abs(p.y - fl.y);
          if (diff < bestDiff) {
            bestDiff = diff;
            nearestVals = [p.n];
          } else if (diff === bestDiff) {
            nearestVals.push(p.n);
          }
        }
        const nearestMedian = medianNumber(nearestVals);
        if (nearestMedian != null) return nearestMedian;
      }
      const allPeerMedian = medianNumber(peers.map((p) => p.n));
      if (allPeerMedian != null) return allPeerMedian;
    }
  }

  // 4. Nearest-year rule in NormRules for targetClean
  if (cfg?.rules) {
    const matchingRules: { year: number; val: number }[] = [];
    for (const [k, rawVal] of Object.entries(cfg.rules)) {
      if (typeof rawVal !== 'number' || !Number.isFinite(rawVal) || rawVal <= 0) continue;
      const parts = k.split('|');
      if (parts.length !== 2) continue;
      const yr = Number(parts[0]);
      if (!Number.isFinite(yr)) continue;
      const ruleDept = normalizeDeptName(parts[1]);
      if (
        ruleDept === targetClean ||
        ((targetClean === 'COMUNITATE' || targetClean === 'ALT_CONSUM') &&
          ruleDept === 'ALT_CONSUM')
      ) {
        matchingRules.push({ year: yr, val: rawVal });
      }
    }
    if (matchingRules.length > 0) {
      if (fl.y != null && Number.isFinite(fl.y)) {
        matchingRules.sort(
          (a, b) => Math.abs(a.year - (fl.y as number)) - Math.abs(b.year - (fl.y as number)) || b.year - a.year
        );
      } else {
        matchingRules.sort((a, b) => b.year - a.year);
      }
      return matchingRules[0].val;
    }
  }

  return null;
}

export function resolveTripNormConsumption(
  g: GitsRecord,
  state: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory' | 'normRules'>,
  tripDept?: string
): number | null {
  const pl = plate(g.a);
  const fl = pl ? state.fleet[pl] : undefined;
  if (!fl) return null;

  const cfg = state.normRules || DEFAULT_NORM_RULES;
  const truckDeptClean = normalizeDeptName(fl.d);
  const explicitCalcDept = !isNonOperationalDept(g.calcDept)
    ? normalizeDeptName(g.calcDept)
    : '';
  if (explicitCalcDept) {
    const resolvedExplicit = lookupNormForDeptOnTruck(fl, explicitCalcDept, cfg, state.fleet);
    if (resolvedExplicit != null) {
      return resolvedExplicit;
    }
    if (truckDeptClean === explicitCalcDept && fl.n != null && fl.n > 0) {
      return fl.n;
    }
    // Never fall back to another department's truck norm when trip calcDept is explicitly selected
    return null;
  }

  const tripDate = g.dp || g.ds;
  const driverDeptAtDate = normalizeDeptName(
    resolveDriverDeptAtDate(g.b, tripDate, state.dept, state.deptHistory)
  );
  const effectiveDriverDept =
    driverDeptAtDate && !isNonOperationalDept(driverDeptAtDate)
      ? driverDeptAtDate
      : '';
  const targetDept =
    effectiveDriverDept ||
    (tripDept && !isNonOperationalDept(tripDept) ? normalizeDeptName(tripDept) : '') ||
    truckDeptClean;

  const ruleForTargetDept = targetDept
    ? lookupNormForDeptOnTruck(fl, targetDept, cfg, state.fleet)
    : null;

  if (
    effectiveDriverDept &&
    truckDeptClean &&
    truckDeptClean !== effectiveDriverDept &&
    ruleForTargetDept != null
  ) {
    return ruleForTargetDept;
  }

  if (fl.n != null && fl.n > 0) return fl.n;
  return ruleForTargetDept;
}

export function resolveGitsEmptyConsumption(
  g: GitsRecord,
  fleet?: FleetTruckMap,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  normRules?: NormRulesConfig,
  tripDept?: string,
  deptMap?: DriverDeptMap,
  deptHistory?: DriverDeptHistoryMap
): number | null {
  if (g.emp != null && Number.isFinite(g.emp) && g.emp > 0) {
    return g.emp;
  }
  if (g.full != null && Number.isFinite(g.full) && g.full > 0 && g.t > 0) {
    const est = g.full - g.t * tonnageCoeff;
    if (Number.isFinite(est) && est > 0) {
      return est;
    }
  }
  if (fleet) {
    if (deptMap || g.calcDept || tripDept) {
      const nVal = resolveTripNormConsumption(
        g,
        { fleet, dept: deptMap || {}, deptHistory, normRules },
        tripDept
      );
      if (nVal != null && Number.isFinite(nVal) && nVal > 0) {
        return nVal;
      }
      if (g.calcDept && !isNonOperationalDept(g.calcDept)) {
        return null;
      }
    }
    const pl = plate(g.a);
    const fl = pl ? fleet[pl] : undefined;
    if (fl) {
      if (fl.n != null && Number.isFinite(fl.n) && fl.n > 0) {
        return fl.n;
      }
      const autoN = resolveAutoNormForTruck(
        fl.y,
        tripDept || fl.d || '',
        normRules || DEFAULT_NORM_RULES,
        fl.altConsum
      );
      if (autoN != null && Number.isFinite(autoN) && autoN > 0) {
        return autoN;
      }
    }
  }
  return null;
}

function compWithIndex(
  r: VolvoRawRow,
  state: AppStorageState,
  gitsByPlate: Map<string, IndexedGitsRecord[]> | null,
  tonnageCoeff = 0.5,
  minKmScor = 500,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): CompResult {
  const a = norm(swap(r.b));
  const pl = plate(r.c);
  const P: GitsRecord[] = [];
  const R: GitsRecord[] = [];

  if (gitsByPlate) {
    const bucket = gitsByPlate.get(pl);
    if (bucket) {
      for (const item of bucket) {
        if (item.normB === a) P.push(item.rec);
        else if (item.normC === a) R.push(item.rec);
      }
    }
  } else {
    for (const g of state.gits) {
      if (plate(g.a) !== pl) continue;
      if (norm(g.b) === a) P.push(g);
      else if (norm(g.c) === a) R.push(g);
    }
  }

  const all = P.concat(R);
  const km = sumKey(all, (g) => g.km) || null;

  const avgFull = (list: GitsRecord[]): number | null => {
    let num = 0;
    let den = 0;
    let sum = 0;
    let cnt = 0;
    for (const g of list) {
      if (g.full != null && g.full > 0) {
        if (g.km > 0) {
          num += g.full * g.km;
          den += g.km;
        }
        sum += g.full;
        cnt += 1;
      }
    }
    if (den > 0) return num / den;
    return cnt > 0 ? sum / cnt : null;
  };

  const avgEmp = (list: GitsRecord[]): number | null => {
    let num = 0;
    let den = 0;
    let sum = 0;
    let cnt = 0;
    for (const g of list) {
      const tripDept = resolveGitsTripDept(g, state, comunitateMinDays, disableComunitateDurationRule);
      const val = resolveGitsEmptyConsumption(
        g,
        state.fleet,
        tonnageCoeff,
        state.normRules,
        tripDept,
        state.dept,
        state.deptHistory
      );
      if (val != null && val > 0) {
        if (g.km > 0) {
          num += val * g.km;
          den += g.km;
        }
        sum += val;
        cnt += 1;
      }
    }
    if (den > 0) return num / den;
    return cnt > 0 ? sum / cnt : null;
  };

  const primaryFull = avgFull(P);
  const full = primaryFull != null ? primaryFull : avgFull(R);
  const primaryEmp = avgEmp(P);
  const emp = primaryEmp != null ? primaryEmp : avgEmp(R);
  const lit = sumKey(all, (g) => g.l) || null;

  const tw = all.filter((g) => g.t > 0);
  const tk = sumKey(tw, (g) => g.km);
  const ton = tk > 0 ? tw.reduce((s, g) => s + g.t * g.km, 0) / tk : null;

  const fl = state.fleet[pl] || {};
  let V: number | null = fl.n == null ? null : fl.n;
  if (all.length > 0) {
    let nNum = 0;
    let nDen = 0;
    let nSum = 0;
    let nCnt = 0;
    for (const g of all) {
      const tripDept = resolveGitsTripDept(g, state, comunitateMinDays, disableComunitateDurationRule);
      const tNorm = resolveTripNormConsumption(g, state, tripDept);
      if (tNorm != null && tNorm > 0) {
        if (g.km > 0) {
          nNum += tNorm * g.km;
          nDen += g.km;
        }
        nSum += tNorm;
        nCnt += 1;
      }
    }
    if (nDen > 0) V = nNum / nDen;
    else if (nCnt > 0) V = nSum / nCnt;
  }
  const fallbackNormV =
    V != null && V > 0
      ? V
      : fl.y != null
        ? resolveAutoNormForTruck(
            fl.y,
            normalizeDeptName(fl.d) || normalizeDeptName(state.dept[a]) || '',
            state.normRules || DEFAULT_NORM_RULES,
            fl.altConsum
          )
        : null;
  if (V == null && fallbackNormV != null) {
    V = fallbackNormV;
  }

  const Rr = r.o ? (r.p ?? 0) / r.o : null;
  const Sx = r.i != null && r.i > 0 && r.j != null && r.j > 0 ? r.i - r.j : null;
  const T = r.m != null && r.m > 10 ? (24 * r.m) / 100 : null;
  const X = full != null && full > 0 && r.l != null && r.l > 0 ? full - r.l : null;
  const AB = emp != null && emp > 0 && V != null && V > 0 ? emp - V : null;

  let sc: number | null = null;
  if ((r.d ?? 0) >= minKmScor) {
    const e = r.e || 0;
    const F_ = r.f || 0;
    const G = r.g || 0;
    const H = r.h || 0;
    const K = r.k || 0;
    const N = r.n || 0;
    const Ss = Math.abs(Sx || 0);
    const x = Math.abs(X || 0);
    const ab = Math.abs(AB || 0);

    const p =
      (e < 45 ? 0 : e >= 90 ? 20 : 15) +
      (F_ < 8 ? 15 : 0) +
      (G < 55 ? 0 : G >= 90 ? 20 : 15) +
      (H < 10 ? 0 : H >= 25 ? 20 : H >= 18 ? 15 : 10) +
      (K > 35 ? 0 : K <= 10 ? 20 : 20 - (K - 10) * (20 / 25)) +
      (N < 70 ? 0 : N >= 90 ? 25 : 20) +
      (Rr != null && Rr < 5 ? 25 - Rr * 4 : 0) +
      (Ss < 4 ? 10 : 0) +
      (x < 1.5 ? Math.max(0, 50 - x * 20) : 0) +
      (ab < 1.5 ? Math.max(0, 50 - ab * 20) : 0);

    const m =
      (F_ >= 7 ? (F_ > 20 ? 10 + Math.floor((F_ - 20) / 10) * 3 : (F_ - 7) * 0.5) : 0) +
      (K > 11 ? (K > 25 ? 10 + Math.floor((K - 25) / 10) * 3 : (K - 11) * 0.5) : 0) +
      (Rr != null && Rr >= 5 ? (Rr > 12 ? 10 + (Rr - 12) : (Rr - 5) * 0.5) : 0) +
      (Ss >= 3.5 ? (Ss - 3.5) * 0.5 : 0) +
      (x >= 1.5 ? (x - 1.5) * 15 + (x > 3.5 ? (x - 3.5) * 3 : 0) : 0) +
      (ab >= 1.5 ? (ab - 1.5) * 15 + (ab > 3.5 ? (ab - 3.5) * 3 : 0) : 0);

    sc = Math.max(0, p - m);
  }

  const normTruckDept = normalizeDeptName(fl.d);
  const normDriverDept = normalizeDeptName(state.dept[a]);

  let W: number | null = null;
  if (r.l != null && r.l > 0) {
    const effectiveTons =
      T != null && T > 0 ? T : ton != null && ton > 0 ? ton : null;
    if (effectiveTons != null && effectiveTons > 0) {
      const estW = r.l - effectiveTons * tonnageCoeff;
      W = estW > 0 ? estW : fallbackNormV != null && fallbackNormV > 0 ? fallbackNormV : null;
    } else {
      W = fallbackNormV != null && fallbackNormV > 0 ? fallbackNormV : r.l;
    }
  } else if (fallbackNormV != null && fallbackNormV > 0) {
    W = fallbackNormV;
  }

  return {
    z: normTruckDept,
    at: normDriverDept,
    W,
    name: swap(r.b),
    pl,
    km,
    full,
    emp,
    lit,
    ton,
    V,
    an: fl.y,
    dep: normTruckDept || normDriverDept || '—',
    Rr,
    Sx,
    T,
    X,
    AB,
    sc,
  };
}

export function comp(
  r: VolvoRawRow,
  state: AppStorageState,
  tonnageCoeff = 0.5,
  minKmScor = 500
): CompResult {
  return compWithIndex(r, state, null, tonnageCoeff, minKmScor);
}

export function getDiffFromNorm(row: ComputedVolvoRow): number | null {
  if (row.c.AB != null && Number.isFinite(row.c.AB)) return row.c.AB;
  if (row.c.W != null && row.c.V != null && row.c.V > 0) {
    return row.c.W - row.c.V;
  }
  return null;
}

export function getRowStatus(
  row: ComputedVolvoRow,
  overLimitThreshold = 1.0
): RowStatus {
  const diff = getDiffFromNorm(row);
  if (diff == null) return 'Fără normă';
  if (diff > overLimitThreshold) return 'Depășire';
  if (diff < -overLimitThreshold) return 'Economie';
  return 'Normal';
}

export function computeExcessLiters(
  diffL100: number | null | undefined,
  km: number | null | undefined
): number | null {
  if (diffL100 == null || !Number.isFinite(diffL100)) return null;
  if (km == null || !Number.isFinite(km) || km <= 0) return null;
  return (diffL100 * km) / 100;
}

const MONTHS_RO_FULL = [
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

const MONTHS_RO_SHORT = [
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

const DATE_PARTS_CACHE = new Map<string, { y: number; m: number; d: number } | null>();

export function parseGitsDateParts(
  raw: string
): { y: number; m: number; d: number } | null {
  if (!raw) return null;
  const cached = DATE_PARTS_CACHE.get(raw);
  if (cached !== undefined) return cached;

  const s = raw.trim();
  let res: { y: number; m: number; d: number } | null = null;
  if (s) {
    // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
    const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (dmy) {
      const d = Number(dmy[1]);
      const m = Number(dmy[2]);
      const y = Number(dmy[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100) {
        res = { y, m, d };
      }
    } else {
      // YYYY-MM-DD or YYYY/MM/DD
      const ymd = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
      if (ymd) {
        const y = Number(ymd[1]);
        const m = Number(ymd[2]);
        const d = Number(ymd[3]);
        if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100) {
          res = { y, m, d };
        }
      } else {
        // DD.MM.YY or DD/MM/YY or DD-MM-YY
        const dmyShort = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2})(?:\s|$)/);
        if (dmyShort) {
          const d = Number(dmyShort[1]);
          const m = Number(dmyShort[2]);
          const y = 2000 + Number(dmyShort[3]);
          if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100) {
            res = { y, m, d };
          }
        }
      }
    }
  }

  if (DATE_PARTS_CACHE.size >= CACHE_LIMIT) DATE_PARTS_CACHE.clear();
  DATE_PARTS_CACHE.set(raw, res);
  return res;
}

export function parseGitsDateMs(raw: string): number | null {
  const p = parseGitsDateParts(raw);
  if (!p) return null;
  return Date.UTC(p.y, p.m - 1, p.d);
}

export function parseGitsDateYmd(raw: string): string | null {
  const p = parseGitsDateParts(raw);
  if (!p) return null;
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function getTripDurationDays(dp: string, ds: string): number | null {
  const ms1 = parseGitsDateMs(dp);
  const ms2 = parseGitsDateMs(ds);
  if (ms1 == null || ms2 == null || ms2 < ms1) return null;
  return Math.round((ms2 - ms1) / 86400000);
}

const SORTED_TRANSITIONS_CACHE = new WeakMap<
  NonNullable<DriverDeptHistoryMap[string]>,
  NonNullable<DriverDeptHistoryMap[string]>
>();

export function resolveDriverDeptAtDate(
  driverName: string,
  tripDateRaw: string,
  deptMap: DriverDeptMap,
  historyMap?: DriverDeptHistoryMap
): string {
  const k = norm(driverName);
  if (!k) return '';
  const transitions = historyMap?.[k];
  if (!transitions || transitions.length === 0) {
    return deptMap[k] || '';
  }
  const ymd = parseGitsDateYmd(tripDateRaw);
  if (!ymd) {
    return deptMap[k] || '';
  }
  if (transitions.length === 1) {
    const t = transitions[0];
    return (ymd < t.effectiveDate ? t.fromDept : t.toDept) || deptMap[k] || '';
  }
  let sorted = SORTED_TRANSITIONS_CACHE.get(transitions);
  if (!sorted) {
    sorted = [...transitions].sort((a, b) =>
      a.effectiveDate.localeCompare(b.effectiveDate)
    );
    SORTED_TRANSITIONS_CACHE.set(transitions, sorted);
  }
  if (ymd < sorted[0].effectiveDate) {
    return sorted[0].fromDept || deptMap[k] || '';
  }
  let active = sorted[0].toDept;
  for (const t of sorted) {
    if (t.effectiveDate <= ymd) {
      active = t.toDept;
    } else {
      break;
    }
  }
  return active || deptMap[k] || '';
}

export function resolveGitsTripDept(
  g: GitsRecord,
  state: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): string {
  const hasTaraColumn = g.tara !== undefined;
  const rawTaraClean = hasTaraColumn
    ? g.tara!.replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').trim()
    : '';
  const taraTrimmed = rawTaraClean === '-' || rawTaraClean === '—' ? '' : rawTaraClean;

  if (isAutoExclusionDept(g.calcDept)) {
    return EXCLUSION_DEPARTMENT;
  }

  const explicitCalc = !isNonOperationalDept(g.calcDept)
    ? normalizeDeptName(g.calcDept)
    : '';
  if (explicitCalc) {
    if (explicitCalc === 'INTERN') return 'INTERN';
    if (explicitCalc === 'COMUNITATE') return 'COMUNITATE';
    if (explicitCalc !== 'EXTERN') {
      return explicitCalc;
    }
    if (hasTaraColumn) {
      return taraTrimmed === '' ? 'COMUNITATE' : 'EXTERN';
    }
    if (!disableComunitateDurationRule) {
      const days = getTripDurationDays(g.dp, g.ds);
      if (days != null && days > comunitateMinDays) {
        return 'COMUNITATE';
      }
    }
    return 'EXTERN';
  }

  const tripDate = g.dp || g.ds;
  const driverDept = resolveDriverDeptAtDate(
    g.b,
    tripDate,
    state.dept,
    state.deptHistory
  );
  const truckDept = state.fleet[plate(g.a)]?.d || '';
  if (isAutoExclusionDept(driverDept) || isAutoExclusionDept(truckDept)) {
    return EXCLUSION_DEPARTMENT;
  }
  const dClean = !isNonOperationalDept(driverDept) ? normalizeDeptName(driverDept) : '';
  const tClean = !isNonOperationalDept(truckDept) ? normalizeDeptName(truckDept) : '';
  const base = dClean || tClean || 'EXTERN';

  // Preserve INTERN and valid operational custom departments (excluded ones already returned EXCLUSION_DEPARTMENT above)
  if (base === 'INTERN') return 'INTERN';
  if (base !== 'EXTERN' && base !== 'COMUNITATE') {
    return base;
  }

  // When Tara column is present in GITS: empty Tara = COMUNITATE, filled Tara = EXTERN
  if (hasTaraColumn) {
    return taraTrimmed === '' ? 'COMUNITATE' : 'EXTERN';
  }

  if (base === 'COMUNITATE') return 'COMUNITATE';

  if (!disableComunitateDurationRule) {
    const days = getTripDurationDays(g.dp, g.ds);
    if (days != null && days > comunitateMinDays) {
      return 'COMUNITATE';
    }
  }
  return 'EXTERN';
}

function extractSingleDateMonth(raw: string): string | null {
  const p = parseGitsDateParts(raw);
  if (!p) return null;
  return `${p.y}-${String(p.m).padStart(2, '0')}`;
}

export function parseTripMonthKey(dp: string, ds: string): string | null {
  return extractSingleDateMonth(ds) || extractSingleDateMonth(dp);
}

export interface TripMonthAllocation {
  monthKey: string;
  days: number;
  totalDays: number;
  fraction: number;
}

export function getTripMonthAllocations(
  dp: string,
  ds: string
): TripMonthAllocation[] {
  const p1 = parseGitsDateParts(dp);
  const p2 = parseGitsDateParts(ds);
  if (!p1 || !p2) {
    const mk = parseTripMonthKey(dp, ds);
    return mk ? [{ monthKey: mk, days: 1, totalDays: 1, fraction: 1 }] : [];
  }

  const monthSpan = (p2.y - p1.y) * 12 + (p2.m - p1.m);
  if (monthSpan < 0 || (monthSpan === 0 && p2.d < p1.d) || monthSpan > 36) {
    const mk = parseTripMonthKey(dp, ds);
    return mk ? [{ monthKey: mk, days: 1, totalDays: 1, fraction: 1 }] : [];
  }

  if (monthSpan === 0) {
    const days = Math.max(1, p2.d - p1.d + 1);
    return [
      {
        monthKey: `${p1.y}-${String(p1.m).padStart(2, '0')}`,
        days,
        totalDays: days,
        fraction: 1,
      },
    ];
  }

  const chunks: Array<{ monthKey: string; days: number }> = [];
  let y = p1.y;
  let m = p1.m;
  for (let i = 0; i <= monthSpan; i++) {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const startDay = i === 0 ? Math.min(p1.d, lastDay) : 1;
    const endDay = i === monthSpan ? Math.min(p2.d, lastDay) : lastDay;
    const days = Math.max(0, endDay - startDay + 1);
    if (days > 0) {
      chunks.push({
        monthKey: `${y}-${String(m).padStart(2, '0')}`,
        days,
      });
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  if (chunks.length === 0) {
    const mk = parseTripMonthKey(dp, ds);
    return mk ? [{ monthKey: mk, days: 1, totalDays: 1, fraction: 1 }] : [];
  }

  const totalDays = chunks.reduce((sum, c) => sum + c.days, 0);
  if (totalDays <= 0) {
    const mk = parseTripMonthKey(dp, ds);
    return mk ? [{ monthKey: mk, days: 1, totalDays: 1, fraction: 1 }] : [];
  }

  return chunks.map((c) => ({
    monthKey: c.monthKey,
    days: c.days,
    totalDays,
    fraction: c.days / totalDays,
  }));
}

export function getEffectiveTripMonthKey(g: GitsRecord): string | null {
  return g.calcMonthKey || parseTripMonthKey(g.dp, g.ds);
}

interface ExpandComunitateCacheEntry {
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  deptHistory: DriverDeptHistoryMap | undefined;
  comunitateMinDays: number;
  disableComunitateDurationRule: boolean;
  result: GitsRecord[];
}

const EXPAND_COMUNITATE_CACHE = new WeakMap<GitsRecord[], ExpandComunitateCacheEntry[]>();

export function expandComunitateTripsByMonth(
  gits: GitsRecord[],
  state?: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = Boolean(DEFAULT_SETTINGS.disableComunitateDurationRule)
): GitsRecord[] {
  if (!state || gits.length === 0) return gits;
  const disableDurationFlag = Boolean(disableComunitateDurationRule);

  const entries = EXPAND_COMUNITATE_CACHE.get(gits);
  if (entries) {
    for (const entry of entries) {
      if (
        entry.fleet === state.fleet &&
        entry.dept === state.dept &&
        entry.deptHistory === state.deptHistory &&
        entry.comunitateMinDays === comunitateMinDays &&
        entry.disableComunitateDurationRule === disableDurationFlag
      ) {
        return entry.result;
      }
    }
  }

  let changed = false;
  const out: GitsRecord[] = [];

  for (const g of gits) {
    // Idempotency guard: already expanded monthly slice must not be split again
    if (g.calcMonthKey) {
      out.push(g);
      continue;
    }

    const tripDept = resolveGitsTripDept(
      g,
      state,
      comunitateMinDays,
      disableComunitateDurationRule
    );
    if (tripDept !== 'COMUNITATE') {
      out.push(g);
      continue;
    }

    const allocations = getTripMonthAllocations(g.dp, g.ds);
    if (allocations.length <= 1) {
      out.push(g);
      continue;
    }

    changed = true;
    for (const alloc of allocations) {
      out.push({
        ...g,
        km: (g.km || 0) * alloc.fraction,
        l: (g.l || 0) * alloc.fraction,
        calcMonthKey: alloc.monthKey,
        splitFraction: alloc.fraction,
      });
    }
  }

  const result = changed ? out : gits;
  const nextEntries = entries ? [...entries.slice(-5)] : [];
  nextEntries.push({
    fleet: state.fleet,
    dept: state.dept,
    deptHistory: state.deptHistory,
    comunitateMinDays,
    disableComunitateDurationRule: disableDurationFlag,
    result,
  });
  EXPAND_COMUNITATE_CACHE.set(gits, nextEntries);
  return result;
}

export function formatMonthRo(monthKey: string, short = false): string {
  const m = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!m) return monthKey;
  const year = m[1];
  const idx = Number(m[2]) - 1;
  const names = short ? MONTHS_RO_SHORT : MONTHS_RO_FULL;
  const name = names[idx] || m[2];
  return `${name} ${year}`;
}

export function getAvailableGitsMonths(
  gits: GitsRecord[],
  volvo?: VolvoRawRow[],
  resolveContext?: {
    state: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>;
    comunitateMinDays?: number;
    disableComunitateDurationRule?: boolean;
  }
): { key: string; label: string }[] {
  const set = new Set<string>();
  const workingGits = resolveContext
    ? expandComunitateTripsByMonth(
        gits,
        resolveContext.state,
        resolveContext.comunitateMinDays,
        resolveContext.disableComunitateDurationRule
      )
    : gits;
  for (const g of workingGits) {
    const mk = getEffectiveTripMonthKey(g);
    if (mk) set.add(mk);
  }
  if (volvo) {
    for (const v of volvo) {
      if (v.monthKey) set.add(v.monthKey);
    }
  }
  return Array.from(set)
    .sort()
    .map((key) => ({ key, label: formatMonthRo(key, false) }));
}

export function getPeriodActiveMonths(
  availableMonths: { key: string; label: string }[],
  selectedMonths: string[],
  include2025 = false
): { key: string; label: string }[] {
  const isAll = selectedMonths.includes('ALL') || selectedMonths.length === 0;
  if (!isAll) {
    const set = new Set(selectedMonths);
    const matched = availableMonths.filter((m) => set.has(m.key));
    return matched.length > 0
      ? matched
      : selectedMonths.map((key) => ({ key, label: formatMonthRo(key, false) }));
  }
  const hasNon2025 = availableMonths.some((m) => !m.key.startsWith('2025-'));
  if (!include2025 && hasNon2025) {
    return availableMonths.filter((m) => !m.key.startsWith('2025-'));
  }
  return availableMonths;
}

export function toggleMonthSelection(
  current: string[],
  monthKey: string
): string[] {
  if (monthKey === 'ALL') return ['ALL'];
  const isAll = current.includes('ALL') || current.length === 0;
  if (isAll) return [monthKey];
  if (current.includes(monthKey)) {
    const next = current.filter((m) => m !== monthKey);
    return next.length > 0 ? next : ['ALL'];
  }
  return [...current, monthKey].sort();
}

export function filterGitsRecordsByMonths(
  gits: GitsRecord[],
  selectedMonths: string | string[],
  include2025 = false,
  respectAllOnly2025Rule = true,
  resolveContext?: {
    state: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>;
    comunitateMinDays?: number;
    disableComunitateDurationRule?: boolean;
  }
): GitsRecord[] {
  const workingGits = resolveContext
    ? expandComunitateTripsByMonth(
        gits,
        resolveContext.state,
        resolveContext.comunitateMinDays,
        resolveContext.disableComunitateDurationRule
      )
    : gits;

  const months = Array.isArray(selectedMonths) ? selectedMonths : [selectedMonths];
  const isAll = !months.length || months.includes('ALL');

  if (isAll) {
    if (!respectAllOnly2025Rule || include2025) return workingGits;
    const hasNon2025 = workingGits.some((g) => {
      const mk = getEffectiveTripMonthKey(g);
      return Boolean(mk && !mk.startsWith('2025-'));
    });
    if (!hasNon2025) return workingGits;
    return workingGits.filter((g) => {
      const mk = getEffectiveTripMonthKey(g);
      return !mk || !mk.startsWith('2025-');
    });
  }

  const monthSet = new Set(months);
  return workingGits.filter((g) => {
    const mk = getEffectiveTripMonthKey(g);
    return Boolean(mk && monthSet.has(mk));
  });
}

export function filterStateByMonth(
  state: AppStorageState,
  selectedMonths: string | string[],
  include2025 = false,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): AppStorageState {
  const months = Array.isArray(selectedMonths) ? selectedMonths : [selectedMonths];
  const isAll = !months.length || months.includes('ALL');

  const monthlyGits = filterGitsRecordsByMonths(state.gits, months, include2025, true, {
    state,
    comunitateMinDays,
    disableComunitateDurationRule,
  });

  const monthSet = new Set(months);
  const volvoHasMonthKeys = state.volvo.some((v) => Boolean(v.monthKey));

  const monthlyVolvo = isAll
    ? (include2025
        ? state.volvo
        : state.volvo.filter((v) => !v.monthKey || !v.monthKey.startsWith('2025-')))
    : state.volvo.filter((v) => {
        if (!v.monthKey) return !volvoHasMonthKeys;
        return monthSet.has(v.monthKey);
      });

  return {
    ...state,
    gits: monthlyGits,
    volvo: monthlyVolvo,
  };
}

export function computeMonthlyConsumptionTrend(
  gits: GitsRecord[],
  options?: {
    fleet?: FleetTruckMap;
    tonnageCoeff?: number;
    normRules?: NormRulesConfig;
    dept?: DriverDeptMap;
    deptHistory?: DriverDeptHistoryMap;
    volvo?: VolvoRawRow[];
    liquidatedDrivers?: LiquidatedDriverMap;
    excludedDrivers?: ExcludedDriverMap;
    comunitateMinDays?: number;
    disableComunitateDurationRule?: boolean;
  }
): MonthlyTrendPoint[] {
  const tonnageCoeff = options?.tonnageCoeff ?? DEFAULT_SETTINGS.tonnageCoeff;
  const workingGits =
    options?.fleet && options?.dept
      ? expandComunitateTripsByMonth(
          gits,
          {
            fleet: options.fleet,
            dept: options.dept,
            deptHistory: options.deptHistory,
          },
          options.comunitateMinDays,
          options.disableComunitateDurationRule
        )
      : gits;

  const buckets = new Map<string, GitsRecord[]>();
  for (const g of workingGits) {
    const mk = getEffectiveTripMonthKey(g);
    if (!mk) continue;
    const list = buckets.get(mk) || [];
    list.push(g);
    buckets.set(mk, list);
  }

  const volvoBuckets = new Map<string, VolvoRawRow[]>();
  if (options?.volvo && options.volvo.length > 0) {
    for (const v of options.volvo) {
      if (!v.monthKey) continue;
      const list = volvoBuckets.get(v.monthKey) || [];
      list.push(v);
      volvoBuckets.set(v.monthKey, list);
    }
  }

  const keySet = new Set<string>([...buckets.keys(), ...volvoBuckets.keys()]);
  const keys = Array.from(keySet).sort();
  const points: MonthlyTrendPoint[] = [];

  const allGitsIndex =
    volvoBuckets.size > 0 && workingGits.length > 0
      ? buildGitsPlateIndex(workingGits)
      : null;

  for (let i = 0; i < keys.length; i++) {
    const monthKey = keys[i];
    const list = buckets.get(monthKey) || [];
    const totalKm = sumKey(list, (g) => g.km);
    const totalLitri = sumKey(list, (g) => g.l);

    const trucksAll = new Set<string>();
    const trucksActive = new Set<string>();
    const volvoTrucksActive = new Set<string>();
    const driversAll = new Set<string>();
    const driversActive = new Set<string>();

    const recordTruck = (pl: string, fromVolvo = false, volvoKmVal = 0) => {
      if (!pl) return;
      trucksAll.add(pl);
      const fl = options?.fleet?.[pl];
      if (!fl?.vanduta && !fl?.exclusDinCalcul && !isAutoExclusionDept(fl?.d)) {
        trucksActive.add(pl);
        if (fromVolvo && volvoKmVal > 0) {
          volvoTrucksActive.add(pl);
        }
      }
    };

    const recordDriver = (rawName: string | undefined) => {
      const dk = norm(rawName);
      if (!dk) return;
      driversAll.add(dk);
      if (
        !options?.liquidatedDrivers?.[dk] &&
        !options?.excludedDrivers?.[dk] &&
        !isAutoExclusionDept(options?.dept?.[dk])
      ) {
        driversActive.add(dk);
      }
    };

    const validFull = list.filter((g) => g.full != null && g.full > 0 && g.km > 0);
    const kmFull = sumKey(validFull, (g) => g.km);
    const avgPlin =
      kmFull > 0
        ? validFull.reduce((s, g) => s + (g.full as number) * g.km, 0) / kmFull
        : null;

    let empNum = 0;
    let empDen = 0;
    for (const g of list) {
      recordTruck(plate(g.a));
      recordDriver(g.b);
      recordDriver(g.c);
      if (g.km <= 0) continue;
      const empVal = resolveGitsEmptyConsumption(
        g,
        options?.fleet,
        tonnageCoeff,
        options?.normRules,
        g.calcDept,
        options?.dept,
        options?.deptHistory
      );
      if (empVal != null && empVal > 0) {
        empNum += empVal * g.km;
        empDen += g.km;
      }
    }
    const avgGol = empDen > 0 ? empNum / empDen : null;

    let volvoKm = 0;
    let volvoLitri = 0;
    let volvoPlinNum = 0;
    let volvoPlinDen = 0;
    let volvoGolNum = 0;
    let volvoGolDen = 0;
    const vList = volvoBuckets.get(monthKey) || [];
    if (vList.length > 0) {
      const monthGitsIndex = list.length > 0 ? buildGitsPlateIndex(list) : allGitsIndex;
      const baseState: AppStorageState = {
        gits: list.length > 0 ? list : workingGits,
        volvo: vList,
        fleet: options?.fleet || {},
        dept: options?.dept || {},
        deptHistory: options?.deptHistory,
        normRules: options?.normRules,
      };
      for (const v of vList) {
        const c = compWithIndex(
          v,
          baseState,
          monthGitsIndex,
          tonnageCoeff,
          0,
          options?.comunitateMinDays,
          options?.disableComunitateDurationRule
        );
        const kmV = v.d ?? 0;
        recordTruck(c.pl || plate(v.c), true, kmV);
        recordDriver(c.name || swap(v.b));
        volvoKm += kmV;
        const rowL = v.l ?? 0;
        if (kmV > 0 && rowL > 0) {
          volvoLitri += (kmV * rowL) / 100;
          volvoPlinNum += rowL * kmV;
          volvoPlinDen += kmV;
        } else if (v.litriVolvoAbs != null && v.litriVolvoAbs > 0) {
          volvoLitri += v.litriVolvoAbs;
        }
        if (kmV > 0 && c.W != null && c.W > 0) {
          volvoGolNum += c.W * kmV;
          volvoGolDen += kmV;
        }
      }
    }

    const prev = points[i - 1];
    const deltaPlinPct =
      prev && prev.avgPlin && avgPlin != null
        ? ((avgPlin - prev.avgPlin) / prev.avgPlin) * 100
        : null;
    const deltaGolPct =
      prev && prev.avgGol && avgGol != null
        ? ((avgGol - prev.avgGol) / prev.avgGol) * 100
        : null;
    const deltaGolL100 =
      prev && prev.avgGol != null && avgGol != null ? avgGol - prev.avgGol : null;

    points.push({
      monthKey,
      label: formatMonthRo(monthKey, false),
      shortLabel: formatMonthRo(monthKey, true),
      tripsCount: list.length,
      totalKm: Math.round(totalKm),
      totalLitri: Math.round(totalLitri),
      avgPlin,
      avgGol,
      deltaPlinPct,
      deltaGolPct,
      deltaGolL100,
      volvoKm: Math.round(volvoKm),
      volvoLitri: Math.round(volvoLitri),
      volvoAvgPlin: volvoPlinDen > 0 ? volvoPlinNum / volvoPlinDen : null,
      volvoAvgGol: volvoGolDen > 0 ? volvoGolNum / volvoGolDen : null,
      truckCount: trucksAll.size,
      activeTruckCount: trucksActive.size,
      volvoActiveTruckCount: volvoTrucksActive.size,
      driverCount: driversAll.size,
      activeDriverCount: driversActive.size,
    });
  }

  return points;
}

export function computeDriverMonthlyEvolution(
  state: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  truckDeptFilter: string = 'ALL',
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): {
  months: { monthKey: string; label: string; shortLabel: string }[];
  drivers: DriverEvolutionSummary[];
} {
  const monthKeySet = new Set<string>();
  const normalizedTruckFilter = truckDeptFilter
    ? normalizeDeptName(truckDeptFilter) || 'ALL'
    : 'ALL';

  interface Bucket {
    tripsCount: number;
    totalKm: number;
    totalLitri: number;
    golNum: number;
    golDen: number;
    plinNum: number;
    plinDen: number;
    normNum: number;
    normDen: number;
    tonNum: number;
    tonDen: number;
    volvoKm: number;
    volvoLitri: number;
    volvoGolNum: number;
    volvoGolDen: number;
    volvoPlinNum: number;
    volvoPlinDen: number;
    deptWeights: Record<string, number>;
  }

  const makeBucket = (): Bucket => ({
    tripsCount: 0,
    totalKm: 0,
    totalLitri: 0,
    golNum: 0,
    golDen: 0,
    plinNum: 0,
    plinDen: 0,
    normNum: 0,
    normDen: 0,
    tonNum: 0,
    tonDen: 0,
    volvoKm: 0,
    volvoLitri: 0,
    volvoGolNum: 0,
    volvoGolDen: 0,
    volvoPlinNum: 0,
    volvoPlinDen: 0,
    deptWeights: {},
  });

  const driverMonthMap = new Map<string, Map<string, Bucket>>();
  const displayNames = new Map<string, string>();
  const driverDeptWeights = new Map<string, Record<string, number>>();
  const gitsByMonth = new Map<string, GitsRecord[]>();

  const ensureBucket = (dKey: string, mk: string, rawName: string): Bucket => {
    if (!displayNames.has(dKey) && rawName) {
      displayNames.set(dKey, rawName);
    }
    let mMap = driverMonthMap.get(dKey);
    if (!mMap) {
      mMap = new Map<string, Bucket>();
      driverMonthMap.set(dKey, mMap);
    }
    let b = mMap.get(mk);
    if (!b) {
      b = makeBucket();
      mMap.set(mk, b);
    }
    return b;
  };

  const expandedGits = expandComunitateTripsByMonth(
    state.gits,
    state,
    comunitateMinDays,
    disableComunitateDurationRule
  );

  for (const g of expandedGits) {
    const mk = getEffectiveTripMonthKey(g);
    if (!mk) continue;
    const mArr = gitsByMonth.get(mk) || [];
    mArr.push(g);
    gitsByMonth.set(mk, mArr);

    const rawDriver = (g.b || '').trim();
    const dKey = norm(rawDriver);
    if (!dKey) continue;
    const pl = plate(g.a);
    const tMeta = pl ? state.fleet[pl] : undefined;
    if (tMeta?.exclusDinCalcul || isAutoExclusionDept(tMeta?.d)) continue;
    if (state.excludedDrivers?.[dKey] || isAutoExclusionDept(state.dept[dKey])) continue;
    if (normalizedTruckFilter !== 'ALL') {
      const tDept = normalizeDeptName(tMeta?.d);
      if (tDept !== normalizedTruckFilter) continue;
    }

    const tripDept = resolveGitsTripDept(
      g,
      state,
      comunitateMinDays,
      disableComunitateDurationRule
    );
    if (isNonOperationalDept(tripDept)) continue;

    monthKeySet.add(mk);
    const b = ensureBucket(dKey, mk, rawDriver);

    const km = g.km > 0 ? g.km : 0;
    const w = km > 0 ? km : 1;
    b.tripsCount += 1;
    b.totalKm += km;
    b.totalLitri += g.l || 0;
    const empVal =
      km > 0
        ? resolveGitsEmptyConsumption(
            g,
            state.fleet,
            tonnageCoeff,
            state.normRules,
            tripDept,
            state.dept,
            state.deptHistory
          )
        : null;
    if (empVal != null && empVal > 0 && km > 0) {
      b.golNum += empVal * km;
      b.golDen += km;
    }
    if (g.full != null && g.full > 0 && km > 0) {
      b.plinNum += g.full * km;
      b.plinDen += km;
    }
    const truckNorm = resolveTripNormConsumption(g, state, tripDept);
    if (truckNorm != null && truckNorm > 0 && km > 0) {
      b.normNum += truckNorm * km;
      b.normDen += km;
    }
    if (g.t > 0 && km > 0) {
      b.tonNum += g.t * km;
      b.tonDen += km;
    }

    b.deptWeights[tripDept] = (b.deptWeights[tripDept] || 0) + w;

    const dw = driverDeptWeights.get(dKey) || {};
    dw[tripDept] = (dw[tripDept] || 0) + w;
    driverDeptWeights.set(dKey, dw);
  }

  // Attribute monthly Volvo Connect telemetry to drivers
  const allGitsIndex = expandedGits.length > 0 ? buildGitsPlateIndex(expandedGits) : null;
  const gitsIndexByMonth = new Map<string, Map<string, IndexedGitsRecord[]>>();
  for (const v of state.volvo) {
    const mk = v.monthKey;
    if (!mk) continue;
    const swappedName = swap(v.b).trim();
    const dKey = norm(swappedName);
    if (!dKey) continue;
    const pl = plate(v.c);
    const tMeta = pl ? state.fleet[pl] : undefined;
    if (tMeta?.exclusDinCalcul || isAutoExclusionDept(tMeta?.d)) continue;
    if (state.excludedDrivers?.[dKey] || isAutoExclusionDept(state.dept[dKey])) continue;
    const tDept = normalizeDeptName(tMeta?.d);
    if (normalizedTruckFilter !== 'ALL' && tDept !== normalizedTruckFilter) {
      continue;
    }

    monthKeySet.add(mk);
    const b = ensureBucket(dKey, mk, swappedName);

    let mIndex = gitsIndexByMonth.get(mk);
    if (!mIndex) {
      const mGits = gitsByMonth.get(mk);
      mIndex = mGits && mGits.length > 0 ? buildGitsPlateIndex(mGits) : allGitsIndex || new Map();
      gitsIndexByMonth.set(mk, mIndex);
    }

    const c = compWithIndex(
      v,
      state,
      mIndex.size > 0 ? mIndex : allGitsIndex,
      tonnageCoeff,
      0,
      comunitateMinDays,
      disableComunitateDurationRule
    );
    const kmV = v.d ?? 0;
    const rowL = v.l ?? 0;
    b.volvoKm += kmV;
    if (kmV > 0 && rowL > 0) {
      b.volvoLitri += (kmV * rowL) / 100;
      b.volvoPlinNum += rowL * kmV;
      b.volvoPlinDen += kmV;
    } else if (v.litriVolvoAbs != null && v.litriVolvoAbs > 0) {
      b.volvoLitri += v.litriVolvoAbs;
    }
    if (kmV > 0 && c.W != null && c.W > 0) {
      b.volvoGolNum += c.W * kmV;
      b.volvoGolDen += kmV;
    }

    const vDept =
      (!isNonOperationalDept(c.at) ? normalizeDeptName(c.at) : '') ||
      (!isNonOperationalDept(c.z) ? normalizeDeptName(c.z) : '') ||
      'EXTERN';
    const w = kmV > 0 ? kmV : 1;
    b.deptWeights[vDept] = (b.deptWeights[vDept] || 0) + w;
    const dw = driverDeptWeights.get(dKey) || {};
    dw[vDept] = (dw[vDept] || 0) + w;
    driverDeptWeights.set(dKey, dw);
  }

  const sortedMonthKeys = Array.from(monthKeySet).sort();
  const months = sortedMonthKeys.map((monthKey) => ({
    monthKey,
    label: formatMonthRo(monthKey, false),
    shortLabel: formatMonthRo(monthKey, true),
  }));

  const drivers: DriverEvolutionSummary[] = [];

  for (const [driverKey, mMap] of driverMonthMap.entries()) {
    const monthsMap: Record<string, DriverMonthlyPoint> = {};
    let totalTrips = 0;
    let totalKm = 0;
    let sumGolNum = 0;
    let sumGolDen = 0;
    let sumPlinNum = 0;
    let sumPlinDen = 0;
    let sumNormNum = 0;
    let sumNormDen = 0;
    let sumVolvoKm = 0;
    let sumVolvoGolNum = 0;
    let sumVolvoGolDen = 0;
    let sumVolvoPlinNum = 0;
    let sumVolvoPlinDen = 0;

    let prevGol: number | null = null;
    let firstGol: number | null = null;
    let latestGol: number | null = null;
    let latestDeltaGol: number | null = null;
    let activeMonthsCount = 0;

    for (const mMeta of months) {
      const b = mMap.get(mMeta.monthKey);
      if (!b) continue;
      activeMonthsCount++;
      totalTrips += b.tripsCount;
      totalKm += b.totalKm;

      sumGolNum += b.golNum;
      sumGolDen += b.golDen;
      sumPlinNum += b.plinNum;
      sumPlinDen += b.plinDen;
      sumNormNum += b.normNum;
      sumNormDen += b.normDen;

      sumVolvoKm += b.volvoKm;
      sumVolvoGolNum += b.volvoGolNum;
      sumVolvoGolDen += b.volvoGolDen;
      sumVolvoPlinNum += b.volvoPlinNum;
      sumVolvoPlinDen += b.volvoPlinDen;

      const avgGol = b.golDen > 0 ? b.golNum / b.golDen : null;
      const avgPlin = b.plinDen > 0 ? b.plinNum / b.plinDen : null;
      const avgNormat = b.normDen > 0 ? b.normNum / b.normDen : null;
      const diffFromNorm =
        avgGol != null && avgNormat != null ? avgGol - avgNormat : null;
      const avgTon = b.tonDen > 0 ? b.tonNum / b.tonDen : null;

      const volvoAvgGol = b.volvoGolDen > 0 ? b.volvoGolNum / b.volvoGolDen : null;
      const volvoAvgPlin = b.volvoPlinDen > 0 ? b.volvoPlinNum / b.volvoPlinDen : null;

      const deltaGolPrev =
        avgGol != null && prevGol != null ? avgGol - prevGol : null;

      if (avgGol != null) {
        if (firstGol == null) firstGol = avgGol;
        prevGol = avgGol;
        latestGol = avgGol;
        latestDeltaGol = deltaGolPrev;
      }

      monthsMap[mMeta.monthKey] = {
        monthKey: mMeta.monthKey,
        shortLabel: mMeta.shortLabel,
        label: mMeta.label,
        tripsCount: b.tripsCount,
        totalKm: Math.round(b.totalKm),
        totalLitri: Math.round(b.totalLitri),
        avgGol,
        avgPlin,
        avgNormat,
        diffFromNorm,
        avgTon,
        deltaGolPrev,
        volvoKm: Math.round(b.volvoKm),
        volvoLitri: Math.round(b.volvoLitri),
        volvoAvgGol,
        volvoAvgPlin,
      };
    }

    const overallAvgGol = sumGolDen > 0 ? sumGolNum / sumGolDen : null;
    const overallAvgPlin = sumPlinDen > 0 ? sumPlinNum / sumPlinDen : null;
    const overallAvgNormat = sumNormDen > 0 ? sumNormNum / sumNormDen : null;
    const overallDiffNorm =
      overallAvgGol != null && overallAvgNormat != null
        ? overallAvgGol - overallAvgNormat
        : null;
    const overallSlopeGol =
      firstGol != null && latestGol != null && activeMonthsCount > 1
        ? latestGol - firstGol
        : null;
    const overallVolvoAvgGol = sumVolvoGolDen > 0 ? sumVolvoGolNum / sumVolvoGolDen : null;
    const overallVolvoAvgPlin = sumVolvoPlinDen > 0 ? sumVolvoPlinNum / sumVolvoPlinDen : null;

    // Resolve driver department: prefer explicit state.dept, only fallback when empty/non-operational
    const explicitDept = normalizeDeptName(state.dept[driverKey]);
    let resolvedDept = explicitDept || '';
    const dw = driverDeptWeights.get(driverKey) || {};
    if (!resolvedDept || isNonOperationalDept(resolvedDept)) {
      const dom = Object.entries(dw).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (dom) resolvedDept = dom;
    }
    const deptsSet = new Set<string>(Object.keys(dw));
    if (resolvedDept && !isNonOperationalDept(resolvedDept)) {
      deptsSet.add(resolvedDept);
    }

    drivers.push({
      driverKey,
      displayName: displayNames.get(driverKey) || driverKey,
      dept: resolvedDept || 'EXTERN',
      deptsInvolved: Array.from(deptsSet),
      isLiquidated: Boolean(state.liquidatedDrivers?.[driverKey]),
      activeMonthsCount,
      totalTrips,
      totalKm: Math.round(totalKm),
      overallAvgGol,
      overallAvgPlin,
      overallAvgNormat,
      overallDiffNorm,
      latestAvgGol: latestGol,
      latestDeltaGol,
      overallSlopeGol,
      overallVolvoKm: Math.round(sumVolvoKm),
      overallVolvoAvgGol,
      overallVolvoAvgPlin,
      monthsMap,
    });
  }

  drivers.sort((a, b) => b.totalKm - a.totalKm || (b.overallVolvoKm ?? 0) - (a.overallVolvoKm ?? 0) || a.displayName.localeCompare(b.displayName));

  return { months, drivers };
}

export function getAvailableGitsYears(
  gits: GitsRecord[],
  volvo?: VolvoRawRow[],
  resolveContext?: {
    state: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>;
    comunitateMinDays?: number;
    disableComunitateDurationRule?: boolean;
  }
): number[] {
  const years = new Set<number>();
  const workingGits = resolveContext
    ? expandComunitateTripsByMonth(
        gits,
        resolveContext.state,
        resolveContext.comunitateMinDays,
        resolveContext.disableComunitateDurationRule
      )
    : gits;
  for (const g of workingGits) {
    const mk = getEffectiveTripMonthKey(g);
    if (!mk) continue;
    const y = Number(mk.slice(0, 4));
    if (Number.isFinite(y)) years.add(y);
  }
  if (volvo) {
    for (const v of volvo) {
      if (!v.monthKey) continue;
      const y = Number(v.monthKey.slice(0, 4));
      if (Number.isFinite(y)) years.add(y);
    }
  }
  return Array.from(years).sort((a, b) => b - a);
}

export function computeAnnualReport(
  state: AppStorageState,
  year: number,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): AnnualReportData {
  const prefix = `${year}-`;
  const baseDepts: string[] = [...DEFAULT_DEPARTMENTS];
  const seenDepts = new Set<string>(baseDepts);
  for (const cd of getAllDepartments(state)) {
    if (!seenDepts.has(cd)) {
      seenDepts.add(cd);
      baseDepts.push(cd);
    }
  }

  interface DeptAcc {
    tripsCount: number;
    km: number;
    litri: number;
    plinNum: number;
    plinDen: number;
    golNum: number;
    golDen: number;
    normNum: number;
    normDen: number;
    tonNum: number;
    tonDen: number;
    volvoKm: number;
    volvoLitri: number;
    volvoPlinNum: number;
    volvoPlinDen: number;
    volvoGolNum: number;
    volvoGolDen: number;
    trucks: Set<string>;
    drivers: Set<string>;
  }

  const makeAcc = (): DeptAcc => ({
    tripsCount: 0,
    km: 0,
    litri: 0,
    plinNum: 0,
    plinDen: 0,
    golNum: 0,
    golDen: 0,
    normNum: 0,
    normDen: 0,
    tonNum: 0,
    tonDen: 0,
    volvoKm: 0,
    volvoLitri: 0,
    volvoPlinNum: 0,
    volvoPlinDen: 0,
    volvoGolNum: 0,
    volvoGolDen: 0,
    trucks: new Set<string>(),
    drivers: new Set<string>(),
  });

  const deptAcc: Record<string, DeptAcc> = {};
  const ensureDeptAcc = (d: string): DeptAcc => {
    if (!seenDepts.has(d)) {
      seenDepts.add(d);
      baseDepts.push(d);
    }
    if (!deptAcc[d]) deptAcc[d] = makeAcc();
    return deptAcc[d];
  };
  for (const d of baseDepts) deptAcc[d] = makeAcc();

  interface MonthBucket {
    kmTotal: number;
    kmByDept: Record<string, number>;
    litriTotal: number;
    golNumTotal: number;
    golDenTotal: number;
    plinNumTotal: number;
    plinDenTotal: number;
    golNumByDept: Record<string, number>;
    golDenByDept: Record<string, number>;
    volvoKmTotal: number;
    volvoKmByDept: Record<string, number>;
    volvoLitriTotal: number;
    volvoGolNumTotal: number;
    volvoGolDenTotal: number;
    volvoPlinNumTotal: number;
    volvoPlinDenTotal: number;
    volvoGolNumByDept: Record<string, number>;
    volvoGolDenByDept: Record<string, number>;
  }

  const makeMonthBucket = (): MonthBucket => ({
    kmTotal: 0,
    kmByDept: {},
    litriTotal: 0,
    golNumTotal: 0,
    golDenTotal: 0,
    plinNumTotal: 0,
    plinDenTotal: 0,
    golNumByDept: {},
    golDenByDept: {},
    volvoKmTotal: 0,
    volvoKmByDept: {},
    volvoLitriTotal: 0,
    volvoGolNumTotal: 0,
    volvoGolDenTotal: 0,
    volvoPlinNumTotal: 0,
    volvoPlinDenTotal: 0,
    volvoGolNumByDept: {},
    volvoGolDenByDept: {},
  });

  const monthBuckets = new Map<string, MonthBucket>();
  const ensureMonthBucket = (mk: string): MonthBucket => {
    let mb = monthBuckets.get(mk);
    if (!mb) {
      mb = makeMonthBucket();
      monthBuckets.set(mk, mb);
    }
    return mb;
  };

  const allTrucks = new Set<string>();
  const allDrivers = new Set<string>();

  let totalTrips = 0;
  let totalKm = 0;
  let totalLitri = 0;
  let totalPlinNum = 0;
  let totalPlinDen = 0;
  let totalGolNum = 0;
  let totalGolDen = 0;
  let totalNormNum = 0;
  let totalNormDen = 0;

  let volvoTotalKm = 0;
  let volvoTotalLitri = 0;
  let volvoTotalPlinNum = 0;
  let volvoTotalPlinDen = 0;
  let volvoTotalGolNum = 0;
  let volvoTotalGolDen = 0;

  const yearGits: GitsRecord[] = [];
  const gitsByMonth = new Map<string, GitsRecord[]>();
  const monthPairWeights = new Map<string, Map<string, Record<string, number>>>();
  const yearPairWeights = new Map<string, Record<string, number>>();

  const addPairWeight = (
    target: Map<string, Record<string, number>>,
    pk: string,
    d: string,
    w: number
  ) => {
    let rec = target.get(pk);
    if (!rec) {
      rec = {};
      target.set(pk, rec);
    }
    rec[d] = (rec[d] || 0) + w;
  };

  const expandedYearGits = expandComunitateTripsByMonth(
    state.gits,
    state,
    comunitateMinDays,
    disableComunitateDurationRule
  );

  for (const g of expandedYearGits) {
    const mk = getEffectiveTripMonthKey(g);
    if (!mk || !mk.startsWith(prefix)) continue;

    yearGits.push(g);
    const mArr = gitsByMonth.get(mk) || [];
    mArr.push(g);
    gitsByMonth.set(mk, mArr);

    const d = resolveGitsTripDept(g, state, comunitateMinDays, disableComunitateDurationRule);
    if (isNonOperationalDept(d)) continue;
    const km = g.km > 0 ? g.km : 0;
    const litri = g.l > 0 ? g.l : 0;
    const tripWeight = g.splitFraction ?? 1;
    const pl = plate(g.a);
    const dr = norm(g.b);
    const normVal = resolveTripNormConsumption(g, state, d);

    const pw = km > 0 ? km : 1;
    let mPwMap = monthPairWeights.get(mk);
    if (!mPwMap) {
      mPwMap = new Map<string, Record<string, number>>();
      monthPairWeights.set(mk, mPwMap);
    }
    if (pl && dr) {
      addPairWeight(mPwMap, `${pl}|${dr}`, d, pw);
      addPairWeight(yearPairWeights, `${pl}|${dr}`, d, pw);
    }
    if (pl && g.c) {
      const dr2 = norm(g.c);
      if (dr2) {
        addPairWeight(mPwMap, `${pl}|${dr2}`, d, pw);
        addPairWeight(yearPairWeights, `${pl}|${dr2}`, d, pw);
      }
    }

    totalTrips += tripWeight;
    totalKm += km;
    totalLitri += litri;
    if (pl) allTrucks.add(pl);
    if (dr) allDrivers.add(dr);

    const da = ensureDeptAcc(d);
    da.tripsCount += tripWeight;
    da.km += km;
    da.litri += litri;
    if (pl) da.trucks.add(pl);
    if (dr) da.drivers.add(dr);

    const mb = ensureMonthBucket(mk);
    mb.kmTotal += km;
    mb.kmByDept[d] = (mb.kmByDept[d] || 0) + km;
    mb.litriTotal += litri;

    if (g.full != null && g.full > 0 && km > 0) {
      totalPlinNum += g.full * km;
      totalPlinDen += km;
      da.plinNum += g.full * km;
      da.plinDen += km;
      mb.plinNumTotal += g.full * km;
      mb.plinDenTotal += km;
    }

    const empVal =
      km > 0
        ? resolveGitsEmptyConsumption(
            g,
            state.fleet,
            tonnageCoeff,
            state.normRules,
            d,
            state.dept,
            state.deptHistory
          )
        : null;
    if (empVal != null && empVal > 0 && km > 0) {
      totalGolNum += empVal * km;
      totalGolDen += km;
      da.golNum += empVal * km;
      da.golDen += km;
      mb.golNumTotal += empVal * km;
      mb.golDenTotal += km;
      mb.golNumByDept[d] = (mb.golNumByDept[d] || 0) + empVal * km;
      mb.golDenByDept[d] = (mb.golDenByDept[d] || 0) + km;
    }

    if (normVal != null && normVal > 0 && km > 0) {
      totalNormNum += normVal * km;
      totalNormDen += km;
      da.normNum += normVal * km;
      da.normDen += km;
    }

    if (g.t > 0 && km > 0) {
      da.tonNum += g.t * km;
      da.tonDen += km;
    }
  }

  // Aggregate Volvo Connect rows belonging to `year` (via v.monthKey)
  const yearVolvo = state.volvo.filter((v) => v.monthKey?.startsWith(prefix));
  if (yearVolvo.length > 0) {
    const yearGitsIndex = yearGits.length > 0 ? buildGitsPlateIndex(yearGits) : null;
    const yearWeightIndex = buildVolvoDeptWeightIndex(
      yearGits,
      state,
      comunitateMinDays,
      disableComunitateDurationRule
    );
    const monthGitsIndices = new Map<string, Map<string, IndexedGitsRecord[]>>();

    for (const v of yearVolvo) {
      const mk = v.monthKey as string;
      let mIndex = monthGitsIndices.get(mk);
      if (!mIndex) {
        const mGits = gitsByMonth.get(mk);
        mIndex = mGits && mGits.length > 0 ? buildGitsPlateIndex(mGits) : yearGitsIndex || new Map();
        monthGitsIndices.set(mk, mIndex);
      }
      const c = compWithIndex(
        v,
        state,
        mIndex.size > 0 ? mIndex : yearGitsIndex,
        tonnageCoeff,
        0,
        comunitateMinDays,
        disableComunitateDurationRule
      );
      const kmV = v.d ?? 0;
      const rowL = v.l ?? 0;
      const rowLitri =
        kmV > 0 && rowL > 0
          ? (kmV * rowL) / 100
          : v.litriVolvoAbs != null && v.litriVolvoAbs > 0
            ? v.litriVolvoAbs
            : 0;
      const pl = c.pl || plate(v.c);
      const dr = norm(c.name);
      if (pl) allTrucks.add(pl);
      if (dr) allDrivers.add(dr);

      volvoTotalKm += kmV;
      volvoTotalLitri += rowLitri;
      if (kmV > 0 && rowL > 0) {
        volvoTotalPlinNum += rowL * kmV;
        volvoTotalPlinDen += kmV;
      }
      if (kmV > 0 && c.W != null && c.W > 0) {
        volvoTotalGolNum += c.W * kmV;
        volvoTotalGolDen += kmV;
      }

      const mb = ensureMonthBucket(mk);
      mb.volvoKmTotal += kmV;
      mb.volvoLitriTotal += rowLitri;
      if (kmV > 0 && rowL > 0) {
        mb.volvoPlinNumTotal += rowL * kmV;
        mb.volvoPlinDenTotal += kmV;
      }
      if (kmV > 0 && c.W != null && c.W > 0) {
        mb.volvoGolNumTotal += c.W * kmV;
        mb.volvoGolDenTotal += kmV;
      }

      const weightsMap = resolveVolvoRowDeptWeights({ r: v, c }, yearWeightIndex, state);
      let totalW = 0;
      for (const [d, val] of Object.entries(weightsMap)) {
        if (val > 0 && !isNonOperationalDept(d)) totalW += val;
      }

      const addShare = (d: string, share: number) => {
        if (share <= 0 || isNonOperationalDept(d)) return;
        const da = ensureDeptAcc(d);
        const wKm = kmV * share;
        const wLit = rowLitri * share;
        da.volvoKm += wKm;
        da.volvoLitri += wLit;
        if (pl) da.trucks.add(pl);
        if (dr) da.drivers.add(dr);
        if (wKm > 0 && rowL > 0) {
          da.volvoPlinNum += rowL * wKm;
          da.volvoPlinDen += wKm;
        }
        if (wKm > 0 && c.W != null && c.W > 0) {
          da.volvoGolNum += c.W * wKm;
          da.volvoGolDen += wKm;
          mb.volvoGolNumByDept[d] = (mb.volvoGolNumByDept[d] || 0) + c.W * wKm;
          mb.volvoGolDenByDept[d] = (mb.volvoGolDenByDept[d] || 0) + wKm;
        }
        mb.volvoKmByDept[d] = (mb.volvoKmByDept[d] || 0) + wKm;
      };

      if (totalW > 0) {
        for (const [d, val] of Object.entries(weightsMap)) {
          if (val > 0 && !isNonOperationalDept(d)) addShare(d, val / totalW);
        }
      }
    }
  }

  const activeDepartments = baseDepts.filter(
    (d) =>
      !isNonOperationalDept(d) &&
      (d === 'EXTERN' ||
        d === 'INTERN' ||
        d === 'COMUNITATE' ||
        deptAcc[d].tripsCount > 0 ||
        deptAcc[d].volvoKm > 0 ||
        (state.customDepartments || []).includes(d))
  );

  const byDept: Record<string, AnnualDeptMetrics> = {};
  for (const d of activeDepartments) {
    const a = deptAcc[d];
    const avgGol = a.golDen > 0 ? a.golNum / a.golDen : null;
    const avgNormat = a.normDen > 0 ? a.normNum / a.normDen : null;
    byDept[d] = {
      departament: d,
      tripsCount: a.tripsCount > 0 ? Math.max(1, Math.round(a.tripsCount)) : 0,
      km: Math.round(a.km),
      litri: Math.round(a.litri),
      avgPlin: a.plinDen > 0 ? a.plinNum / a.plinDen : null,
      avgGol,
      avgNormat,
      diffFromNorm: avgGol != null && avgNormat != null ? avgGol - avgNormat : null,
      avgTon: a.tonDen > 0 ? a.tonNum / a.tonDen : null,
      truckCount: a.trucks.size,
      driverCount: a.drivers.size,
      volvoKm: Math.round(a.volvoKm),
      volvoLitri: Math.round(a.volvoLitri),
      volvoAvgPlin: a.volvoPlinDen > 0 ? a.volvoPlinNum / a.volvoPlinDen : null,
      volvoAvgGol: a.volvoGolDen > 0 ? a.volvoGolNum / a.volvoGolDen : null,
    };
  }

  const sortedMonths = Array.from(monthBuckets.keys()).sort();
  let cumKmTotal = 0;
  const cumKmDept: Record<string, number> = {};
  let cumLitriTotal = 0;
  let cumGolNum = 0;
  let cumGolDen = 0;
  let cumPlinNum = 0;
  let cumPlinDen = 0;
  const cumGolNumDept: Record<string, number> = {};
  const cumGolDenDept: Record<string, number> = {};

  let cumVolvoKmTotal = 0;
  const cumVolvoKmDept: Record<string, number> = {};
  let cumVolvoLitriTotal = 0;
  let cumVolvoGolNum = 0;
  let cumVolvoGolDen = 0;
  let cumVolvoPlinNum = 0;
  let cumVolvoPlinDen = 0;
  const cumVolvoGolNumDept: Record<string, number> = {};
  const cumVolvoGolDenDept: Record<string, number> = {};

  const months: AnnualMonthPoint[] = sortedMonths.map((monthKey) => {
    const mb = monthBuckets.get(monthKey)!;
    cumKmTotal += mb.kmTotal;
    cumLitriTotal += mb.litriTotal;
    cumGolNum += mb.golNumTotal;
    cumGolDen += mb.golDenTotal;
    cumPlinNum += mb.plinNumTotal;
    cumPlinDen += mb.plinDenTotal;

    cumVolvoKmTotal += mb.volvoKmTotal;
    cumVolvoLitriTotal += mb.volvoLitriTotal;
    cumVolvoGolNum += mb.volvoGolNumTotal;
    cumVolvoGolDen += mb.volvoGolDenTotal;
    cumVolvoPlinNum += mb.volvoPlinNumTotal;
    cumVolvoPlinDen += mb.volvoPlinDenTotal;

    const round2 = (v: number | null) =>
      v != null && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;

    const kmByDept: Record<string, number> = {};
    const avgGolByDept: Record<string, number | null> = {};
    const cumKmByDept: Record<string, number> = {};
    const cumAvgGolByDept: Record<string, number | null> = {};

    const volvoKmByDept: Record<string, number> = {};
    const volvoAvgGolByDept: Record<string, number | null> = {};
    const cumVolvoKmByDept: Record<string, number> = {};
    const cumVolvoAvgGolByDept: Record<string, number | null> = {};

    for (const d of activeDepartments) {
      const mKm = mb.kmByDept[d] || 0;
      const mGolDen = mb.golDenByDept[d] || 0;
      const mGolNum = mb.golNumByDept[d] || 0;
      cumKmDept[d] = (cumKmDept[d] || 0) + mKm;
      cumGolNumDept[d] = (cumGolNumDept[d] || 0) + mGolNum;
      cumGolDenDept[d] = (cumGolDenDept[d] || 0) + mGolDen;

      kmByDept[d] = Math.round(mKm);
      avgGolByDept[d] = round2(mGolDen > 0 ? mGolNum / mGolDen : null);
      cumKmByDept[d] = Math.round(cumKmDept[d]);
      cumAvgGolByDept[d] = round2(
        cumGolDenDept[d] > 0 ? cumGolNumDept[d] / cumGolDenDept[d] : null
      );

      const mVKm = mb.volvoKmByDept[d] || 0;
      const mVGolDen = mb.volvoGolDenByDept[d] || 0;
      const mVGolNum = mb.volvoGolNumByDept[d] || 0;
      cumVolvoKmDept[d] = (cumVolvoKmDept[d] || 0) + mVKm;
      cumVolvoGolNumDept[d] = (cumVolvoGolNumDept[d] || 0) + mVGolNum;
      cumVolvoGolDenDept[d] = (cumVolvoGolDenDept[d] || 0) + mVGolDen;

      volvoKmByDept[d] = Math.round(mVKm);
      volvoAvgGolByDept[d] = round2(mVGolDen > 0 ? mVGolNum / mVGolDen : null);
      cumVolvoKmByDept[d] = Math.round(cumVolvoKmDept[d]);
      cumVolvoAvgGolByDept[d] = round2(
        cumVolvoGolDenDept[d] > 0 ? cumVolvoGolNumDept[d] / cumVolvoGolDenDept[d] : null
      );
    }

    return {
      monthKey,
      shortLabel: formatMonthRo(monthKey, true),
      label: formatMonthRo(monthKey, false),
      kmTotal: Math.round(mb.kmTotal),
      kmExtern: kmByDept.EXTERN || 0,
      kmIntern: kmByDept.INTERN || 0,
      kmComunitate: kmByDept.COMUNITATE || 0,
      kmByDept,
      avgGolByDept,
      litriTotal: Math.round(mb.litriTotal),
      avgGolMonth: round2(mb.golDenTotal > 0 ? mb.golNumTotal / mb.golDenTotal : null),
      cumKmTotal: Math.round(cumKmTotal),
      cumKmExtern: cumKmByDept.EXTERN || 0,
      cumKmIntern: cumKmByDept.INTERN || 0,
      cumKmComunitate: cumKmByDept.COMUNITATE || 0,
      cumKmByDept,
      cumLitriTotal: Math.round(cumLitriTotal),
      cumAvgGolTotal: round2(cumGolDen > 0 ? cumGolNum / cumGolDen : null),
      cumAvgPlinTotal: round2(cumPlinDen > 0 ? cumPlinNum / cumPlinDen : null),
      cumAvgGolExtern: cumAvgGolByDept.EXTERN ?? null,
      cumAvgGolIntern: cumAvgGolByDept.INTERN ?? null,
      cumAvgGolComunitate: cumAvgGolByDept.COMUNITATE ?? null,
      cumAvgGolByDept,
      volvoKmTotal: Math.round(mb.volvoKmTotal),
      volvoKmByDept,
      volvoLitriTotal: Math.round(mb.volvoLitriTotal),
      volvoAvgGolMonth: round2(mb.volvoGolDenTotal > 0 ? mb.volvoGolNumTotal / mb.volvoGolDenTotal : null),
      volvoAvgPlinMonth: round2(mb.volvoPlinDenTotal > 0 ? mb.volvoPlinNumTotal / mb.volvoPlinDenTotal : null),
      volvoAvgGolByDept,
      cumVolvoKmTotal: Math.round(cumVolvoKmTotal),
      cumVolvoKmByDept,
      cumVolvoLitriTotal: Math.round(cumVolvoLitriTotal),
      cumVolvoAvgGolTotal: round2(cumVolvoGolDen > 0 ? cumVolvoGolNum / cumVolvoGolDen : null),
      cumVolvoAvgPlinTotal: round2(cumVolvoPlinDen > 0 ? cumVolvoPlinNum / cumVolvoPlinDen : null),
      cumVolvoAvgGolByDept,
    };
  });

  return {
    year,
    totalTrips: totalTrips > 0 ? Math.max(1, Math.round(totalTrips)) : 0,
    totalKm: Math.round(totalKm),
    totalLitri: Math.round(totalLitri),
    avgPlin: totalPlinDen > 0 ? totalPlinNum / totalPlinDen : null,
    avgGol: totalGolDen > 0 ? totalGolNum / totalGolDen : null,
    avgNormat: totalNormDen > 0 ? totalNormNum / totalNormDen : null,
    volvoTotalKm: Math.round(volvoTotalKm),
    volvoTotalLitri: Math.round(volvoTotalLitri),
    volvoAvgPlin: volvoTotalPlinDen > 0 ? volvoTotalPlinNum / volvoTotalPlinDen : null,
    volvoAvgGol: volvoTotalGolDen > 0 ? volvoTotalGolNum / volvoTotalGolDen : null,
    truckCount: allTrucks.size,
    driverCount: allDrivers.size,
    departments: activeDepartments,
    byDept,
    months,
  };
}

export function computeAnnualTop3Drivers(
  state: AppStorageState,
  year: number,
  options?: {
    deptFilter?: string;
    truckDeptFilter?: string;
    tonnageCoeff?: number;
    minKmScor?: number;
    comunitateMinDays?: number;
    overLimitThreshold?: number;
    minKmOverride?: number;
  }
): AnnualTopDriversResult {
  const deptFilter = options?.deptFilter
    ? normalizeDeptName(options.deptFilter) || 'ALL'
    : 'ALL';
  const truckDeptFilter = options?.truckDeptFilter
    ? normalizeDeptName(options.truckDeptFilter) || 'ALL'
    : 'ALL';
  const tonnageCoeff = options?.tonnageCoeff ?? DEFAULT_SETTINGS.tonnageCoeff;
  const minKmScor = options?.minKmScor ?? DEFAULT_SETTINGS.minKmScor;
  const comunitateMinDays =
    options?.comunitateMinDays ?? DEFAULT_SETTINGS.comunitateMinDays;
  const overLimitThreshold =
    options?.overLimitThreshold ?? DEFAULT_SETTINGS.overLimitThreshold;

  const prefix = `${year}-`;
  const yearMonthsSet = new Set<string>();
  const expandedTopGits = expandComunitateTripsByMonth(
    state.gits,
    state,
    comunitateMinDays
  );
  const availableYears = getAvailableGitsYears(expandedTopGits);
  const isLatestYear = availableYears.length > 0 && availableYears[0] === year;

  interface MonthBucket {
    km: number;
    golNum: number;
    golDen: number;
    normNum: number;
    normDen: number;
    matchedGolNum: number;
    matchedGolDen: number;
    matchedNormNum: number;
    matchedNormDen: number;
  }

  interface TruckAcc {
    plate: string;
    km: number;
    weight: number;
    tripsCount: number;
    golNum: number;
    golDen: number;
    normNum: number;
    normDen: number;
  }

  interface DriverAcc {
    driverKey: string;
    displayName: string;
    totalKm: number;
    tripsCount: number;
    golNum: number;
    golDen: number;
    plinNum: number;
    plinDen: number;
    normNum: number;
    normDen: number;
    matchedGolNum: number;
    matchedGolDen: number;
    matchedNormNum: number;
    matchedNormDen: number;
    tonNum: number;
    tonDen: number;
    deptWeights: Record<string, number>;
    truckKm: Record<string, number>;
    truckAccMap: Map<string, TruckAcc>;
    months: Map<string, MonthBucket>;
  }

  const accMap = new Map<string, DriverAcc>();

  for (const g of expandedTopGits) {
    const mk = getEffectiveTripMonthKey(g);
    if (!mk || !mk.startsWith(prefix)) continue;

    const pl = plate(g.a);
    if (
      pl &&
      (state.fleet[pl]?.exclusDinCalcul || isAutoExclusionDept(state.fleet[pl]?.d))
    ) {
      continue;
    }

    const rawName = (g.b || '').trim() || (g.c || '').trim();
    const dKey = norm(rawName);
    if (!dKey) continue;
    const driverRegDept = normalizeDeptName(state.dept[dKey]);
    if (!driverRegDept) continue;
    if (
      state.liquidatedDrivers?.[dKey] ||
      state.excludedDrivers?.[dKey] ||
      isAutoExclusionDept(driverRegDept) ||
      isNonOperationalDept(driverRegDept)
    ) {
      continue;
    }

    if (deptFilter === 'ALL' && driverRegDept === 'INTERN') continue;
    if (deptFilter !== 'ALL' && driverRegDept !== deptFilter) continue;

    if (truckDeptFilter !== 'ALL') {
      const truckDeptClean = pl ? normalizeDeptName(state.fleet[pl]?.d) : '';
      if (truckDeptClean !== truckDeptFilter) continue;
    }

    const tripDept = resolveGitsTripDept(g, state, comunitateMinDays);

    yearMonthsSet.add(mk);

    let acc = accMap.get(dKey);
    if (!acc) {
      acc = {
        driverKey: dKey,
        displayName: rawName,
        totalKm: 0,
        tripsCount: 0,
        golNum: 0,
        golDen: 0,
        plinNum: 0,
        plinDen: 0,
        normNum: 0,
        normDen: 0,
        matchedGolNum: 0,
        matchedGolDen: 0,
        matchedNormNum: 0,
        matchedNormDen: 0,
        tonNum: 0,
        tonDen: 0,
        deptWeights: {},
        truckKm: {},
        truckAccMap: new Map(),
        months: new Map(),
      };
      accMap.set(dKey, acc);
    }

    const km = g.km > 0 ? g.km : 0;
    const w = km > 0 ? km : 1;
    const tripWeight = g.splitFraction ?? 1;
    acc.tripsCount += tripWeight;
    acc.totalKm += km;

    let truckAcc: TruckAcc | null = null;
    if (pl) {
      acc.truckKm[pl] = (acc.truckKm[pl] || 0) + w;
      truckAcc = acc.truckAccMap.get(pl) || null;
      if (!truckAcc) {
        truckAcc = {
          plate: pl,
          km: 0,
          weight: 0,
          tripsCount: 0,
          golNum: 0,
          golDen: 0,
          normNum: 0,
          normDen: 0,
        };
        acc.truckAccMap.set(pl, truckAcc);
      }
      truckAcc.km += km;
      truckAcc.weight += w;
      truckAcc.tripsCount += tripWeight;
    }

    acc.deptWeights[tripDept] = (acc.deptWeights[tripDept] || 0) + w;

    let mb = acc.months.get(mk);
    if (!mb) {
      mb = {
        km: 0,
        golNum: 0,
        golDen: 0,
        normNum: 0,
        normDen: 0,
        matchedGolNum: 0,
        matchedGolDen: 0,
        matchedNormNum: 0,
        matchedNormDen: 0,
      };
      acc.months.set(mk, mb);
    }
    mb.km += km;

    const resolvedEmp =
      km > 0
        ? resolveGitsEmptyConsumption(
            g,
            state.fleet,
            tonnageCoeff,
            state.normRules,
            tripDept,
            state.dept,
            state.deptHistory
          )
        : null;
    const hasEmp = resolvedEmp != null && resolvedEmp > 0 && km > 0;
    if (hasEmp) {
      const empVal = resolvedEmp as number;
      acc.golNum += empVal * km;
      acc.golDen += km;
      mb.golNum += empVal * km;
      mb.golDen += km;
      if (truckAcc) {
        truckAcc.golNum += empVal * km;
        truckAcc.golDen += km;
      }
    }
    if (g.full != null && g.full > 0 && km > 0) {
      acc.plinNum += g.full * km;
      acc.plinDen += km;
    }

    const fl = pl ? state.fleet[pl] : undefined;
    const truckNorm = resolveTripNormConsumption(g, state, tripDept);

    const hasNorm = truckNorm != null && truckNorm > 0 && km > 0;
    if (hasNorm) {
      const normVal = truckNorm as number;
      acc.normNum += normVal * km;
      acc.normDen += km;
      mb.normNum += normVal * km;
      mb.normDen += km;
      if (truckAcc) {
        truckAcc.normNum += normVal * km;
        truckAcc.normDen += km;
      }
    }
    if (hasEmp && hasNorm) {
      const empVal = resolvedEmp as number;
      const normVal = truckNorm as number;
      acc.matchedGolNum += empVal * km;
      acc.matchedGolDen += km;
      acc.matchedNormNum += normVal * km;
      acc.matchedNormDen += km;
      mb.matchedGolNum += empVal * km;
      mb.matchedGolDen += km;
      mb.matchedNormNum += normVal * km;
      mb.matchedNormDen += km;
    }
    if (g.t > 0 && km > 0) {
      acc.tonNum += g.t * km;
      acc.tonDen += km;
    }
  }

  // Optional Volvo telemetry matched per driver only for the latest GITS year
  interface VolvoTelemetryAcc {
    km: number;
    scoreNum: number;
    scoreDen: number;
    golNum: number;
    golDen: number;
    ecoNum: number;
    ecoDen: number;
    cruiseNum: number;
    cruiseDen: number;
    idleNum: number;
    idleDen: number;
  }

  const volvoByDriver = new Map<string, VolvoTelemetryAcc>();
  if (isLatestYear && state.volvo.length > 0) {
    const computed = computeAllVolvoRows(state, tonnageCoeff, minKmScor);
    for (const row of computed) {
      const pl = row.c.pl || plate(row.r.c);
      if (pl && state.fleet[pl]?.exclusDinCalcul) continue;
      const dKey = norm(row.c.name);
      if (
        !dKey ||
        !state.dept[dKey] ||
        state.liquidatedDrivers?.[dKey] ||
        state.excludedDrivers?.[dKey]
      ) {
        continue;
      }
      const driverAcc = accMap.get(dKey);
      if (!driverAcc) continue;
      if (truckDeptFilter !== 'ALL') {
        const tDept = pl ? normalizeDeptName(state.fleet[pl]?.d) : '';
        if (tDept !== truckDeptFilter) continue;
      }
      const dKm = row.r.d ?? 0;
      if (dKm <= 0) continue;

      let vt = volvoByDriver.get(dKey);
      if (!vt) {
        vt = {
          km: 0,
          scoreNum: 0,
          scoreDen: 0,
          golNum: 0,
          golDen: 0,
          ecoNum: 0,
          ecoDen: 0,
          cruiseNum: 0,
          cruiseDen: 0,
          idleNum: 0,
          idleDen: 0,
        };
        volvoByDriver.set(dKey, vt);
      }
      vt.km += dKm;
      if (row.c.sc != null) {
        vt.scoreNum += row.c.sc * dKm;
        vt.scoreDen += dKm;
      }
      if (row.c.W != null && row.c.W > 0) {
        vt.golNum += row.c.W * dKm;
        vt.golDen += dKm;
      }
      if (row.r.g != null) {
        vt.ecoNum += row.r.g * dKm;
        vt.ecoDen += dKm;
      }
      if (row.r.e != null) {
        vt.cruiseNum += row.r.e * dKm;
        vt.cruiseDen += dKm;
      }
      if (row.r.k != null) {
        vt.idleNum += row.r.k * dKm;
        vt.idleDen += dKm;
      }
    }
  }

  const totalYearMonths = yearMonthsSet.size;
  const minMonthsThreshold = totalYearMonths >= 6 ? 3 : totalYearMonths >= 3 ? 2 : 1;

  interface Candidate {
    acc: DriverAcc;
    dept: string;
    primaryTruck: string;
    primaryTruckYear: number | null;
    trucks: AnnualTopDriverTruckRef[];
    activeMonths: number;
    monthsWithinNorm: number;
    evalMonthsCount: number;
    avgGolGits: number | null;
    avgPlinGits: number | null;
    avgNormat: number | null;
    diffFromNorm: number | null;
    litersSaved: number | null;
    avgTon: number | null;
    volvoScore: number | null;
    volvoGol: number | null;
    ecoPct: number | null;
    cruisePct: number | null;
    idleRate: number | null;
    consistencyStdDev: number | null;
    trendSlope: number | null;
  }

  const candidatesAllDept: Candidate[] = [];

  for (const acc of accMap.values()) {
    const explicit = normalizeDeptName(state.dept[acc.driverKey]);
    const domTripDept =
      Object.entries(acc.deptWeights).sort((a, b) => b[1] - a[1])[0]?.[0] || 'EXTERN';
    const resolvedDept =
      explicit && !isNonOperationalDept(explicit) ? explicit : domTripDept;
    if (deptFilter === 'ALL' && resolvedDept === 'INTERN') continue;

    const vt = volvoByDriver.get(acc.driverKey);
    const volvoScore = vt && vt.scoreDen > 0 ? vt.scoreNum / vt.scoreDen : null;
    const volvoGol = vt && vt.golDen > 0 ? vt.golNum / vt.golDen : null;
    const ecoPct = vt && vt.ecoDen > 0 ? vt.ecoNum / vt.ecoDen : null;
    const cruisePct = vt && vt.cruiseDen > 0 ? vt.cruiseNum / vt.cruiseDen : null;
    const idleRate = vt && vt.idleDen > 0 ? vt.idleNum / vt.idleDen : null;

    if (acc.golDen <= 0 && volvoGol == null) continue;

    const avgGolGits = acc.golDen > 0 ? acc.golNum / acc.golDen : null;
    const avgNormat = acc.normDen > 0 ? acc.normNum / acc.normDen : null;
    const avgPlinGits = acc.plinDen > 0 ? acc.plinNum / acc.plinDen : null;
    const avgTon = acc.tonDen > 0 ? acc.tonNum / acc.tonDen : null;

    const trucks: AnnualTopDriverTruckRef[] = Array.from(acc.truckAccMap.values())
      .sort((a, b) => b.km - a.km || b.weight - a.weight)
      .map((ta) => ({
        plate: ta.plate,
        year: state.fleet[ta.plate]?.y ?? null,
        km: Math.round(ta.km),
        tripsCount: ta.tripsCount > 0 ? Math.max(1, Math.round(ta.tripsCount)) : 0,
        avgGolGits: ta.golDen > 0 ? ta.golNum / ta.golDen : null,
        normat:
          ta.normDen > 0
            ? ta.normNum / ta.normDen
            : (state.fleet[ta.plate]?.n ?? null),
      }));

    const primaryTruck = trucks[0]?.plate || '—';
    const primaryTruckYear = trucks[0]?.year ?? null;

    const sortedMonthKeys = Array.from(acc.months.keys()).sort();
    const monthlyDiffs: number[] = [];
    const monthlyGols: number[] = [];
    let monthsWithinNorm = 0;
    let evalMonthsCount = 0;

    for (const mk of sortedMonthKeys) {
      const mb = acc.months.get(mk)!;
      if (mb.golDen > 0) {
        const mGol = mb.golNum / mb.golDen;
        monthlyGols.push(mGol);
        if (mb.matchedGolDen > 0 && mb.matchedNormDen > 0) {
          const mDiff =
            mb.matchedGolNum / mb.matchedGolDen -
            mb.matchedNormNum / mb.matchedNormDen;
          monthlyDiffs.push(mDiff);
          evalMonthsCount++;
          if (mDiff <= overLimitThreshold * 0.5) {
            monthsWithinNorm++;
          }
        } else if (mb.normDen > 0) {
          const mNorm = mb.normNum / mb.normDen;
          const mDiff = mGol - mNorm;
          monthlyDiffs.push(mDiff);
          evalMonthsCount++;
          if (mDiff <= overLimitThreshold * 0.5) {
            monthsWithinNorm++;
          }
        }
      }
    }

    const spreadSeries = monthlyDiffs.length >= 2 ? monthlyDiffs : monthlyGols;
    let consistencyStdDev: number | null = null;
    if (spreadSeries.length >= 2) {
      const mean = spreadSeries.reduce((s, x) => s + x, 0) / spreadSeries.length;
      const variance =
        spreadSeries.reduce((s, x) => s + (x - mean) * (x - mean), 0) /
        spreadSeries.length;
      consistencyStdDev = Math.sqrt(variance);
    }

    let trendSlope: number | null = null;
    if (spreadSeries.length >= 2) {
      const half = Math.max(1, Math.floor(spreadSeries.length / 2));
      const firstHalf =
        spreadSeries.slice(0, half).reduce((s, x) => s + x, 0) / half;
      const secondArr = spreadSeries.slice(spreadSeries.length - half);
      const secondHalf =
        secondArr.reduce((s, x) => s + x, 0) / secondArr.length;
      trendSlope = secondHalf - firstHalf;
    }

    const matchedGol = acc.matchedGolDen > 0 ? acc.matchedGolNum / acc.matchedGolDen : null;
    const matchedNorm = acc.matchedNormDen > 0 ? acc.matchedNormNum / acc.matchedNormDen : null;
    const diffFromNorm =
      matchedGol != null && matchedNorm != null
        ? matchedGol - matchedNorm
        : avgGolGits != null && avgNormat != null
          ? avgGolGits - avgNormat
          : null;
    const normEvalKm = acc.matchedGolDen > 0 ? acc.matchedGolDen : acc.golDen;
    const litersSaved =
      diffFromNorm != null && normEvalKm > 0
        ? -(diffFromNorm * normEvalKm) / 100
        : null;

    candidatesAllDept.push({
      acc,
      dept: resolvedDept,
      primaryTruck,
      primaryTruckYear,
      trucks,
      activeMonths: acc.months.size,
      monthsWithinNorm,
      evalMonthsCount,
      avgGolGits,
      avgPlinGits,
      avgNormat,
      diffFromNorm,
      litersSaved,
      avgTon,
      volvoScore,
      volvoGol,
      ecoPct,
      cruisePct,
      idleRate,
      consistencyStdDev,
      trendSlope,
    });
  }

  const totalActiveDriversInYear = candidatesAllDept.length;
  if (totalActiveDriversInYear === 0) {
    return {
      year,
      eligibleCount: 0,
      totalActiveDriversInYear: 0,
      minKmThreshold: 0,
      minMonthsThreshold,
      hasVolvoTelemetry: false,
      top3: [],
      runnersUp: [],
    };
  }

  const monthQualified = candidatesAllDept.filter(
    (c) => c.activeMonths >= minMonthsThreshold
  );
  const kmPool = (monthQualified.length >= 3 ? monthQualified : candidatesAllDept)
    .map((c) => c.acc.totalKm)
    .sort((a, b) => a - b);
  const medianKm = kmPool[Math.floor(kmPool.length / 2)] || 0;
  const hasExplicitMinKm =
    options?.minKmOverride != null && Number.isFinite(options.minKmOverride);

  let minKmThreshold = hasExplicitMinKm
    ? Math.max(0, options!.minKmOverride as number)
    : totalYearMonths >= 6
      ? 20000
      : Math.max(3000, totalYearMonths * 3000);
  let eligible = candidatesAllDept.filter((c) =>
    hasExplicitMinKm
      ? c.acc.totalKm >= minKmThreshold
      : c.activeMonths >= minMonthsThreshold && c.acc.totalKm >= minKmThreshold
  );

  if (!hasExplicitMinKm) {
    if (eligible.length < Math.min(3, monthQualified.length)) {
      minKmThreshold = Math.max(1000, Math.round((medianKm * 0.45) / 500) * 500);
      eligible = monthQualified.filter((c) => c.acc.totalKm >= minKmThreshold);
    }
    if (eligible.length < Math.min(3, monthQualified.length)) {
      minKmThreshold = 0;
      eligible = [...monthQualified];
    }
    if (eligible.length === 0) {
      minKmThreshold = 0;
      eligible = [...candidatesAllDept];
    }
  }

  const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));
  const maxKm = Math.max(...eligible.map((c) => c.acc.totalKm), 1);
  const maxSaved = Math.max(...eligible.map((c) => Math.max(0, c.litersSaved ?? 0)), 1);
  const tonVals = eligible
    .map((c) => c.avgTon)
    .filter((t): t is number => t != null && t > 0)
    .sort((a, b) => a - b);
  const medianTon = tonVals.length > 0 ? tonVals[Math.floor(tonVals.length / 2)] : null;
  const poolGols = eligible
    .map((c) => c.avgGolGits ?? c.volvoGol)
    .filter((v): v is number => v != null && v > 0)
    .sort((a, b) => a - b);
  const medianPoolGol =
    poolGols.length > 0 ? poolGols[Math.floor(poolGols.length / 2)] : 25;
  const hasAnyVolvo = eligible.some((c) => c.volvoScore != null || c.ecoPct != null);

  const scored: {
    candidate: Candidate;
    rigorousIndex: number;
    breakdown: AnnualTopDriverItem['breakdown'];
  }[] = eligible.map((c) => {
    // Pillar 1: Fuel efficiency vs truck Normat (or vs peer department median if Normat missing)
    let normScore: number;
    if (c.diffFromNorm != null) {
      const effectiveDiff =
        c.volvoGol != null && c.avgNormat != null
          ? 0.8 * c.diffFromNorm + 0.2 * (c.volvoGol - c.avgNormat)
          : c.diffFromNorm;
      if (effectiveDiff <= -2.5) normScore = 100;
      else if (effectiveDiff <= 0) normScore = 74 + (-effectiveDiff / 2.5) * 26;
      else if (effectiveDiff <= 3.0) normScore = 74 - (effectiveDiff / 3.0) * 60;
      else normScore = 10;
    } else {
      const cons = c.avgGolGits ?? c.volvoGol ?? medianPoolGol;
      const relDiff = cons - medianPoolGol;
      if (relDiff <= -2.5) normScore = 98;
      else if (relDiff <= 0) normScore = 75 + (-relDiff / 2.5) * 23;
      else if (relDiff <= 4.0) normScore = 75 - (relDiff / 4.0) * 58;
      else normScore = 14;
    }
    normScore = clamp(normScore);

    // Pillar 2: Annual KM volume + real liters saved + tonnage compensation
    let volumeScore: number;
    const tonAdj =
      medianTon != null && c.avgTon != null && (c.diffFromNorm ?? 0) <= 0
        ? clamp((c.avgTon - medianTon) * 2.5, -2, 6)
        : 0;
    if (c.litersSaved != null) {
      const kmPart = Math.pow(clamp(c.acc.totalKm / maxKm, 0, 1), 0.85) * 48;
      const savedPart =
        c.litersSaved >= 0
          ? Math.pow(clamp(c.litersSaved / maxSaved, 0, 1), 0.85) * 52
          : clamp(14 + (c.litersSaved / maxSaved) * 18, 0, 14);
      volumeScore = clamp(kmPart + savedPart + tonAdj);
    } else {
      const kmPart = Math.pow(clamp(c.acc.totalKm / maxKm, 0, 1), 0.85) * 86;
      volumeScore = clamp(kmPart + 8 + tonAdj);
    }

    // Pillar 3: Month-to-month consistency & active month coverage
    const coverage = c.activeMonths / Math.max(1, totalYearMonths);
    const withinRatio =
      c.evalMonthsCount > 0 ? c.monthsWithinNorm / c.evalMonthsCount : 0.72;
    const stability =
      c.consistencyStdDev != null ? clamp(100 - c.consistencyStdDev * 18) : 72;
    const consistencyScore = clamp(
      coverage * 30 + withinRatio * 42 + stability * 0.28 + 3
    );

    // Pillar 4: Volvo Connect telemetry (when matched)
    let telemetryScore: number | null = null;
    if (c.volvoScore != null || c.ecoPct != null || c.cruisePct != null) {
      const scNorm = c.volvoScore != null ? clamp((c.volvoScore / 128) * 100) : 68;
      const ecoNorm = c.ecoPct != null ? clamp(c.ecoPct) : 65;
      const cruiseNorm = c.cruisePct != null ? clamp(c.cruisePct) : 65;
      const idleNorm =
        c.idleRate != null ? clamp(100 - Math.max(0, c.idleRate - 7) * 3.0) : 74;
      telemetryScore = clamp(
        scNorm * 0.5 + ecoNorm * 0.2 + cruiseNorm * 0.15 + idleNorm * 0.15
      );
    }

    // Pillar 5: Annual trend (improvement over the year + staying below normat)
    const slopePart =
      c.trendSlope != null ? clamp(74 - c.trendSlope * 12) : 72;
    const trendScore = clamp(
      c.diffFromNorm != null && c.diffFromNorm < 0
        ? slopePart * 0.78 + 22
        : slopePart * 0.88
    );

    const rigorousIndex = clamp(
      telemetryScore != null
        ? normScore * 0.4 +
            volumeScore * 0.2 +
            consistencyScore * 0.15 +
            telemetryScore * 0.15 +
            trendScore * 0.1
        : normScore * 0.46 +
            volumeScore * 0.24 +
            consistencyScore * 0.18 +
            trendScore * 0.12
    );

    return {
      candidate: c,
      rigorousIndex: Math.round(rigorousIndex * 10) / 10,
      breakdown: {
        normScore: Math.round(normScore * 10) / 10,
        volumeScore: Math.round(volumeScore * 10) / 10,
        consistencyScore: Math.round(consistencyScore * 10) / 10,
        telemetryScore:
          telemetryScore != null ? Math.round(telemetryScore * 10) / 10 : null,
        trendScore: Math.round(trendScore * 10) / 10,
      },
    };
  });

  scored.sort(
    (a, b) =>
      b.rigorousIndex - a.rigorousIndex ||
      (b.candidate.litersSaved ?? 0) - (a.candidate.litersSaved ?? 0) ||
      b.candidate.acc.totalKm - a.candidate.acc.totalKm
  );

  const medals: ('AUR' | 'ARGINT' | 'BRONZ')[] = ['AUR', 'ARGINT', 'BRONZ'];
  const mapItem = (
    item: (typeof scored)[number],
    idx: number
  ): AnnualTopDriverItem => ({
    rank: idx + 1,
    medal: idx < 3 ? medals[idx] : null,
    driverKey: item.candidate.acc.driverKey,
    displayName: item.candidate.acc.displayName,
    dept: item.candidate.dept,
    primaryTruck: item.candidate.primaryTruck,
    primaryTruckYear: item.candidate.primaryTruckYear,
    trucks: item.candidate.trucks,
    totalKm: Math.round(item.candidate.acc.totalKm),
    tripsCount:
      item.candidate.acc.tripsCount > 0
        ? Math.max(1, Math.round(item.candidate.acc.tripsCount))
        : 0,
    activeMonths: item.candidate.activeMonths,
    totalYearMonths,
    monthsWithinNorm: item.candidate.monthsWithinNorm,
    evalMonthsCount: item.candidate.evalMonthsCount,
    avgGolGits: item.candidate.avgGolGits,
    avgPlinGits: item.candidate.avgPlinGits,
    avgNormat: item.candidate.avgNormat,
    diffFromNorm: item.candidate.diffFromNorm,
    litersSaved:
      item.candidate.litersSaved != null
        ? Math.round(item.candidate.litersSaved)
        : null,
    avgTon: item.candidate.avgTon,
    volvoScore: item.candidate.volvoScore,
    volvoGol: item.candidate.volvoGol,
    ecoPct: item.candidate.ecoPct,
    cruisePct: item.candidate.cruisePct,
    idleRate: item.candidate.idleRate,
    consistencyStdDev: item.candidate.consistencyStdDev,
    trendSlope: item.candidate.trendSlope,
    rigorousIndex: item.rigorousIndex,
    breakdown: item.breakdown,
  });

  const top3 = scored.slice(0, 3).map((item, idx) => mapItem(item, idx));
  const runnersUp = scored.slice(3, 5).map((item, idx) => mapItem(item, idx + 3));

  return {
    year,
    eligibleCount: eligible.length,
    totalActiveDriversInYear,
    minKmThreshold,
    minMonthsThreshold,
    hasVolvoTelemetry: hasAnyVolvo,
    top3,
    runnersUp,
  };
}

export function computeMonthlyTruckBreakdown(
  state: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): MonthlyTruckCountRow[] {
  const firstTripMonthByPlate = new Map<string, string>();
  const monthPlateWeights = new Map<string, Map<string, Record<string, number>>>();
  const expandedGits = expandComunitateTripsByMonth(
    state.gits,
    state,
    comunitateMinDays,
    disableComunitateDurationRule
  );

  for (const g of expandedGits) {
    const mk = getEffectiveTripMonthKey(g);
    const pl = plate(g.a);
    if (!mk || !pl) continue;
    const meta = state.fleet[pl];
    if (meta?.exclusDinCalcul || isAutoExclusionDept(meta?.d)) continue;
    const d = resolveGitsTripDept(g, state, comunitateMinDays, disableComunitateDurationRule);
    if (isNonOperationalDept(d)) continue;

    const existingFirst = firstTripMonthByPlate.get(pl);
    if (!existingFirst || mk < existingFirst) {
      firstTripMonthByPlate.set(pl, mk);
    }

    let pMap = monthPlateWeights.get(mk);
    if (!pMap) {
      pMap = new Map();
      monthPlateWeights.set(mk, pMap);
    }
    let rec = pMap.get(pl);
    if (!rec) {
      rec = {};
      pMap.set(pl, rec);
    }
    rec[d] = (rec[d] || 0) + (g.km > 0 ? g.km : 1);
  }

  const resolvePrimaryDept = (w: Record<string, number>): string => {
    let bestDept = 'EXTERN';
    let bestW = -1;
    for (const [d, val] of Object.entries(w)) {
      if (val > bestW) {
        bestW = val;
        bestDept = d;
      }
    }
    return bestDept;
  };

  const fleetPlates = Object.keys(state.fleet);
  const sortedMonths = Array.from(monthPlateWeights.keys()).sort();

  return sortedMonths.map((monthKey) => {
    const pMap = monthPlateWeights.get(monthKey)!;
    const deptCounts: Record<string, number> = {};
    const soldActivePlates: string[] = [];

    for (const [pl, w] of pMap.entries()) {
      const dept = resolvePrimaryDept(w);
      deptCounts[dept] = (deptCounts[dept] || 0) + 1;

      if (state.fleet[pl]?.vanduta) {
        soldActivePlates.push(pl);
      }
    }

    // Parked trucks from CAMIOANE list: unsold, non-excluded, no trips in monthKey, and already had their first trip <= monthKey
    const parkedPlates: string[] = [];
    for (const pl of fleetPlates) {
      const meta = state.fleet[pl];
      if (!meta || meta.vanduta || meta.exclusDinCalcul || isAutoExclusionDept(meta.d)) continue;
      if (pMap.has(pl)) continue;
      const firstMk = firstTripMonthByPlate.get(pl);
      if (firstMk && firstMk <= monthKey) {
        parkedPlates.push(pl);
      }
    }

    parkedPlates.sort();
    soldActivePlates.sort();

    const activeTrucks = pMap.size;
    const parkedCount = parkedPlates.length;

    return {
      monthKey,
      label: formatMonthRo(monthKey, false),
      shortLabel: formatMonthRo(monthKey, true),
      totalTrucks: activeTrucks + parkedCount,
      activeTrucks,
      externCount: deptCounts.EXTERN || 0,
      internCount: deptCounts.INTERN || 0,
      comunitateCount: deptCounts.COMUNITATE || 0,
      deptCounts,
      parkedCount,
      soldWithTripsCount: soldActivePlates.length,
      parkedPlates,
      soldActivePlates,
    };
  });
}

export function computeAllVolvoRows(
  state: AppStorageState,
  tonnageCoeff = 0.5,
  minKmScor = 500,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): ComputedVolvoRow[] {
  const gitsByPlate = buildGitsPlateIndex(state.gits);

  const base = state.volvo.map((r, idx) => {
    const c = compWithIndex(
      r,
      state,
      gitsByPlate,
      tonnageCoeff,
      minKmScor,
      comunitateMinDays,
      disableComunitateDurationRule
    );
    const D = r.d ?? 0;
    const AC = c.sc;
    const AV = D < 200 || AC == null ? null : AC * D;
    return { idx, r, c, AV };
  });

  // O(N log N) grouped ranking preserving exact tie-break by original index
  const aoMap = new Array<number | null>(base.length).fill(null);
  const awMap = new Array<number | null>(base.length).fill(null);

  const scGroups = new Map<string, { pos: number; val: number }[]>();
  const avGroups = new Map<string, { pos: number; val: number }[]>();

  for (let i = 0; i < base.length; i++) {
    const x = base[i];
    const gk = `${x.c.an ?? ''}|${x.c.z}`;
    if (x.c.sc != null) {
      let arr = scGroups.get(gk);
      if (!arr) {
        arr = [];
        scGroups.set(gk, arr);
      }
      arr.push({ pos: i, val: x.c.sc });
    }
    if (x.AV != null) {
      let arr = avGroups.get(gk);
      if (!arr) {
        arr = [];
        avGroups.set(gk, arr);
      }
      arr.push({ pos: i, val: x.AV });
    }
  }

  for (const arr of scGroups.values()) {
    arr.sort((a, b) => b.val - a.val || a.pos - b.pos);
    for (let rank = 0; rank < arr.length; rank++) {
      const { pos } = arr[rank];
      if ((base[pos].r.d ?? 0) > 6000) {
        aoMap[pos] = rank + 1;
      }
    }
  }

  for (const arr of avGroups.values()) {
    arr.sort((a, b) => b.val - a.val || a.pos - b.pos);
    for (let rank = 0; rank < arr.length; rank++) {
      const { pos } = arr[rank];
      if ((base[pos].r.d ?? 0) > 6000) {
        awMap[pos] = rank + 1;
      }
    }
  }

  return base.map((x, i) => {
    const D = x.r.d ?? 0;
    const AO = aoMap[i];
    const AW = awMap[i];

    const r = x.r;
    const c = x.c;
    const AD = c.km ?? 0;
    const AE = c.full ?? 0;
    const AF = c.emp ?? 0;
    const V = c.V ?? 0;
    const AP = D * (r.l ?? 0) > 0 ? (r.l ?? 0) * D : null;
    const AQ = AD > 0 ? AD : null;

    const cells: (string | number | null | undefined)[] = [
      c.name, // A (0)
      r.b, // B (1)
      r.c, // C (2)
      r.d, // D (3)
      r.e, // E (4)
      r.f, // F (5)
      r.g, // G (6)
      r.h, // H (7)
      r.i, // I (8)
      r.j, // J (9)
      r.k, // K (10)
      r.l, // L (11)
      r.m, // M (12)
      r.n, // N (13)
      r.o, // O (14)
      r.p, // P (15)
      r.monthKey ? formatMonthRo(r.monthKey, false) : (D && r.f ? r.f * D : '—'), // Q (16) - LUNA
      c.Rr, // R (17)
      c.Sx, // S (18)
      c.T, // T (19)
      V > 0 && D > 0 ? (V * D) / 100 : null, // U (20)
      c.V, // V (21)
      c.W, // W (22)
      c.X, // X (23)
      c.an ?? null, // Y (24)
      c.z, // Z (25)
      D > 0 && (r.k ?? 0) > 0 ? (r.k ?? 0) * D : null, // AA (26)
      c.AB, // AB (27)
      c.sc, // AC (28)
      c.km, // AD (29)
      c.full, // AE (30)
      c.emp, // AF (31)
      c.lit, // AG (32)
      AF > 0 && AD > 0 ? (AF * AD) / 100 : null, // AH (33)
      c.ton, // AI (34)
      D > 0 && (r.g ?? 0) > 0 ? (r.g ?? 0) * D : null, // AJ (35)
      D > 0 && (r.n ?? 0) > 0 ? (r.n ?? 0) * D : null, // AK (36)
      D > 0 && c.Rr != null ? c.Rr * D : null, // AL (37)
      D > 0 && (r.e ?? 0) > 0 ? (r.e ?? 0) * D : null, // AM (38)
      D > 0 ? D : null, // AN (39)
      AO, // AO (40)
      AP, // AP (41)
      AQ, // AQ (42)
      AD > 0 && AE > 0 ? AE * AD : null, // AR (43)
      AQ != null && AQ > 0 && AP != null && AP > 0 ? AP - AQ : 0, // AS (44)
      c.at, // AT (45)
      AD * (c.ton ?? 0) > 0 ? AD * (c.ton ?? 0) : null, // AU (46)
      x.AV, // AV (47)
      AW, // AW (48)
    ];

    return {
      idx: x.idx,
      r,
      c,
      AV: x.AV,
      AO,
      AW,
      cells,
    };
  });
}

type DeptBucketKey = string;

export interface VolvoDeptWeightIndex {
  monthPairWeights: Map<string, Record<string, number>>;
  pairWeights: Map<string, Record<string, number>>;
  monthDriverWeights: Map<string, Record<string, number>>;
  driverWeights: Map<string, Record<string, number>>;
  monthPlateWeights: Map<string, Record<string, number>>;
  plateWeights: Map<string, Record<string, number>>;
}

function accumulateWeight(
  map: Map<string, Record<string, number>>,
  key: string,
  dept: string,
  w: number
): void {
  if (!key || !dept) return;
  let rec = map.get(key);
  if (!rec) {
    rec = {};
    map.set(key, rec);
  }
  rec[dept] = (rec[dept] || 0) + Math.max(w, 0.001);
}

export function buildVolvoDeptWeightIndex(
  gits: GitsRecord[],
  state: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): VolvoDeptWeightIndex {
  const monthPairWeights = new Map<string, Record<string, number>>();
  const pairWeights = new Map<string, Record<string, number>>();
  const monthDriverWeights = new Map<string, Record<string, number>>();
  const driverWeights = new Map<string, Record<string, number>>();
  const monthPlateWeights = new Map<string, Record<string, number>>();
  const plateWeights = new Map<string, Record<string, number>>();

  const workingGits = expandComunitateTripsByMonth(
    gits,
    state,
    comunitateMinDays,
    disableComunitateDurationRule
  );

  for (const g of workingGits) {
    const d = resolveGitsTripDept(g, state, comunitateMinDays, disableComunitateDurationRule);
    if (!d || isNonOperationalDept(d)) continue;
    const pl = plate(g.a);
    const drB = norm(g.b);
    const drC = norm(g.c);
    const mk = getEffectiveTripMonthKey(g) || '';
    const w = g.km > 0 ? g.km : 1;

    if (pl) {
      accumulateWeight(plateWeights, pl, d, w);
      if (mk) accumulateWeight(monthPlateWeights, `${mk}|${pl}`, d, w);
    }
    if (drB) {
      accumulateWeight(driverWeights, drB, d, w);
      if (mk) accumulateWeight(monthDriverWeights, `${mk}|${drB}`, d, w);
      if (pl) {
        accumulateWeight(pairWeights, `${pl}|${drB}`, d, w);
        if (mk) accumulateWeight(monthPairWeights, `${mk}|${pl}|${drB}`, d, w);
      }
    }
    if (drC) {
      accumulateWeight(driverWeights, drC, d, w);
      if (mk) accumulateWeight(monthDriverWeights, `${mk}|${drC}`, d, w);
      if (pl) {
        accumulateWeight(pairWeights, `${pl}|${drC}`, d, w);
        if (mk) accumulateWeight(monthPairWeights, `${mk}|${pl}|${drC}`, d, w);
      }
    }
  }

  return {
    monthPairWeights,
    pairWeights,
    monthDriverWeights,
    driverWeights,
    monthPlateWeights,
    plateWeights,
  };
}

export function resolveVolvoRowDeptWeights(
  row: { r: VolvoRawRow; c?: { pl?: string; name?: string; at?: string; z?: string; dep?: string } },
  weightIndex: VolvoDeptWeightIndex,
  state?: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'>
): Record<string, number> {
  const pl = row.c?.pl || plate(row.r.c);
  const rawName = row.c?.name || swap(row.r.b);
  const dr = norm(rawName);
  const mk = row.r.monthKey || '';

  const candidates = [
    mk && pl && dr ? weightIndex.monthPairWeights.get(`${mk}|${pl}|${dr}`) : undefined,
    mk && dr ? weightIndex.monthDriverWeights.get(`${mk}|${dr}`) : undefined,
    mk && pl ? weightIndex.monthPlateWeights.get(`${mk}|${pl}`) : undefined,
    pl && dr ? weightIndex.pairWeights.get(`${pl}|${dr}`) : undefined,
    dr ? weightIndex.driverWeights.get(dr) : undefined,
    pl ? weightIndex.plateWeights.get(pl) : undefined,
  ];

  for (const cand of candidates) {
    if (!cand) continue;
    let total = 0;
    for (const val of Object.values(cand)) {
      if (val > 0) total += val;
    }
    if (total > 0) return cand;
  }

  const regAtDate =
    state && rawName && mk
      ? resolveDriverDeptAtDate(rawName, `${mk}-15`, state.dept, state.deptHistory)
      : '';
  const candDriver =
    (!isNonOperationalDept(regAtDate) ? normalizeDeptName(regAtDate) : '') ||
    (!isNonOperationalDept(row.c?.at) ? normalizeDeptName(row.c?.at) : '') ||
    (state && dr && !isNonOperationalDept(state.dept[dr]) ? normalizeDeptName(state.dept[dr]) : '');
  const candTruck =
    (!isNonOperationalDept(row.c?.z) ? normalizeDeptName(row.c?.z) : '') ||
    (state && pl && !isNonOperationalDept(state.fleet[pl]?.d)
      ? normalizeDeptName(state.fleet[pl]?.d)
      : '');
  const candRow = !isNonOperationalDept(row.c?.dep) ? normalizeDeptName(row.c?.dep) : '';

  const fallback = candDriver || candTruck || candRow || 'EXTERN';
  return { [fallback]: 1 };
}

export function getDeptShareFromWeights(
  weights: Record<string, number>,
  targetDept: string
): { share: number; dominantDept: string } {
  let totalW = 0;
  let dominantDept = 'EXTERN';
  let bestW = -1;
  for (const [d, val] of Object.entries(weights)) {
    if (val <= 0 || isNonOperationalDept(d)) continue;
    totalW += val;
    if (val > bestW) {
      bestW = val;
      dominantDept = d;
    }
  }
  if (totalW <= 0) {
    return { share: 0, dominantDept: 'EXTERN' };
  }
  const cleanTarget = targetDept ? normalizeDeptName(targetDept) : 'ALL';
  if (!cleanTarget || cleanTarget === 'ALL') {
    return { share: 1, dominantDept };
  }
  const targetW = weights[cleanTarget] || 0;
  return {
    share: targetW > 0 ? targetW / totalW : 0,
    dominantDept,
  };
}

export function computeAnalizaSummary(
  rows: ComputedVolvoRow[],
  state?: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): AnalizaDeptRow[] {
  const depts: DeptBucketKey[] = state
    ? getAllDepartments(state)
    : [...DEFAULT_DEPARTMENTS];
  const deptSet = new Set<string>(depts);

  interface DeptAcc {
    rowCount: number;
    tripsCount: number;
    kmGits: number;
    litriGits: number;
    fullNum: number;
    fullDen: number;
    empNum: number;
    empDen: number;
    tonNum: number;
    tonDen: number;
    condusVolvoKm: number;
    litriVolvo: number;
    plinVolvoNum: number;
    plinVolvoDen: number;
    golVolvoNum: number;
    golVolvoDen: number;
    scorNum: number;
    scorDen: number;
  }

  const makeAcc = (): DeptAcc => ({
    rowCount: 0,
    tripsCount: 0,
    kmGits: 0,
    litriGits: 0,
    fullNum: 0,
    fullDen: 0,
    empNum: 0,
    empDen: 0,
    tonNum: 0,
    tonDen: 0,
    condusVolvoKm: 0,
    litriVolvo: 0,
    plinVolvoNum: 0,
    plinVolvoDen: 0,
    golVolvoNum: 0,
    golVolvoDen: 0,
    scorNum: 0,
    scorDen: 0,
  });

  const accByDept: Record<DeptBucketKey, DeptAcc> = {};
  const ensureDept = (d: string): DeptAcc | null => {
    if (!d || isNonOperationalDept(d)) return null;
    if (!deptSet.has(d)) {
      deptSet.add(d);
      depts.push(d);
    }
    if (!accByDept[d]) accByDept[d] = makeAcc();
    return accByDept[d];
  };
  for (const d of depts) accByDept[d] = makeAcc();

  const plateDeptWeights = new Map<string, Record<DeptBucketKey, number>>();
  const driverDeptWeights = new Map<string, Record<DeptBucketKey, number>>();

  const addWeight = (
    map: Map<string, Record<DeptBucketKey, number>>,
    key: string,
    d: DeptBucketKey,
    w: number
  ) => {
    if (!key || isNonOperationalDept(d)) return;
    let rec = map.get(key);
    if (!rec) {
      rec = {};
      map.set(key, rec);
    }
    rec[d] = (rec[d] || 0) + Math.max(w, 0.001);
  };

  const gitsList = state?.gits
    ? expandComunitateTripsByMonth(
        state.gits,
        state,
        comunitateMinDays,
        disableComunitateDurationRule
      )
    : [];

  const weightIndex = state
    ? buildVolvoDeptWeightIndex(gitsList, state, comunitateMinDays, disableComunitateDurationRule)
    : buildVolvoDeptWeightIndex([], { fleet: {}, dept: {} }, comunitateMinDays, disableComunitateDurationRule);

  for (const g of gitsList) {
    const d = state
      ? resolveGitsTripDept(g, state, comunitateMinDays, disableComunitateDurationRule)
      : 'EXTERN';
    if (isNonOperationalDept(d)) continue;
    const b = ensureDept(d);
    if (!b) continue;
    b.tripsCount += g.splitFraction ?? 1;
    b.kmGits += g.km || 0;
    b.litriGits += g.l || 0;
    if (g.full != null && g.full > 0 && g.km > 0) {
      b.fullNum += g.full * g.km;
      b.fullDen += g.km;
    }
    const empVal =
      g.km > 0
        ? resolveGitsEmptyConsumption(
            g,
            state?.fleet,
            tonnageCoeff,
            state?.normRules,
            d,
            state?.dept,
            state?.deptHistory
          )
        : null;
    if (empVal != null && empVal > 0 && g.km > 0) {
      b.empNum += empVal * g.km;
      b.empDen += g.km;
    }
    if (g.t > 0 && g.km > 0) {
      b.tonNum += g.t * g.km;
      b.tonDen += g.km;
    }

    const pl = plate(g.a);
    const dr = norm(g.b);
    const w = g.km > 0 ? g.km : 1;
    addWeight(plateDeptWeights, pl, d, w);
    addWeight(driverDeptWeights, dr, d, w);
  }

  for (const x of rows) {
    const pl = x.c.pl || plate(x.r.c);
    const dr = norm(x.c.name);
    const rowWeights = resolveVolvoRowDeptWeights(x, weightIndex, state);
    const D = x.r.d ?? 0;

    const addVolvoShare = (d: DeptBucketKey, share: number, countRow: boolean) => {
      if (share <= 0 || isNonOperationalDept(d)) return;
      const b = ensureDept(d);
      if (!b) return;
      if (countRow) b.rowCount += 1;
      const wKm = D * share;
      b.condusVolvoKm += wKm;

      const rowL = x.r.l ?? 0;
      // Formula: (KM de pe coloana D * coloana L / 100) (coloana K inclusa deja)
      const calcRowLitri = wKm > 0 && rowL > 0 ? (wKm * rowL) / 100 : 0;
      if (calcRowLitri > 0) {
        b.litriVolvo += calcRowLitri;
      } else if (x.r.litriVolvoAbs != null && x.r.litriVolvoAbs > 0) {
        b.litriVolvo += x.r.litriVolvoAbs * share;
      }

      if (wKm > 0 && rowL > 0) {
        b.plinVolvoNum += rowL * wKm;
        b.plinVolvoDen += wKm;
      }
      if (wKm > 0 && x.c.W != null && x.c.W > 0) {
        b.golVolvoNum += x.c.W * wKm;
        b.golVolvoDen += wKm;
      }
      if (wKm > 0 && x.c.sc != null) {
        b.scorNum += x.c.sc * wKm;
        b.scorDen += wKm;
      }

      const wWeight = wKm > 0 ? wKm : 1;
      addWeight(plateDeptWeights, pl, d, wWeight);
      addWeight(driverDeptWeights, dr, d, wWeight);

      // If there were no GITS rows, still attribute fallback GITS metrics & weights
      if (!state) {
        if ((x.c.km ?? 0) > 0) {
          b.kmGits += (x.c.km ?? 0) * share;
          b.litriGits += (x.c.lit ?? 0) * share;
          if (x.c.full != null && x.c.full > 0) {
            b.fullNum += x.c.full * (x.c.km as number) * share;
            b.fullDen += (x.c.km as number) * share;
          }
          if (x.c.emp != null && x.c.emp > 0) {
            b.empNum += x.c.emp * (x.c.km as number) * share;
            b.empDen += (x.c.km as number) * share;
          }
          if (x.c.ton != null && x.c.ton > 0) {
            b.tonNum += x.c.ton * (x.c.km as number) * share;
            b.tonDen += (x.c.km as number) * share;
          }
        }
      }
    };

    let totalWeight = 0;
    let dominantDept: DeptBucketKey = 'EXTERN';
    let maxW = -1;
    for (const [d, val] of Object.entries(rowWeights)) {
      if (val <= 0 || isNonOperationalDept(d)) continue;
      totalWeight += val;
      if (val > maxW) {
        maxW = val;
        dominantDept = d;
      }
    }
    if (totalWeight > 0) {
      for (const [d, val] of Object.entries(rowWeights)) {
        if (val > 0 && !isNonOperationalDept(d)) {
          addVolvoShare(d, val / totalWeight, d === dominantDept);
        }
      }
    } else {
      addVolvoShare('EXTERN', 1, true);
    }
  }

  // Assign each unique truck and driver to a single primary department so COMUNITATE is deducted from EXTERN
  const truckCounts: Record<DeptBucketKey, number> = {};
  const driverCounts: Record<DeptBucketKey, number> = {};

  const resolvePrimaryDept = (w: Record<DeptBucketKey, number>): DeptBucketKey => {
    let bestDept = 'EXTERN';
    let bestW = -1;
    for (const [d, val] of Object.entries(w)) {
      if (val > bestW) {
        bestW = val;
        bestDept = d;
      }
    }
    return bestDept;
  };

  for (const w of plateDeptWeights.values()) {
    const pd = resolvePrimaryDept(w);
    truckCounts[pd] = (truckCounts[pd] || 0) + 1;
  }
  for (const w of driverDeptWeights.values()) {
    const pd = resolvePrimaryDept(w);
    driverCounts[pd] = (driverCounts[pd] || 0) + 1;
  }

  return depts.map((d) => {
    const b = accByDept[d] || makeAcc();
    return {
      departament: d,
      rowCount: b.rowCount,
      truckCount: truckCounts[d] || 0,
      driverCount: driverCounts[d] || 0,
      tripsCount: b.tripsCount > 0 ? Math.max(1, Math.round(b.tripsCount)) : 0,
      kmGits: Math.round(b.kmGits),
      litriGits: Math.round(b.litriGits),
      condusVolvoKm: Math.round(b.condusVolvoKm),
      litriVolvo: Math.round(b.litriVolvo),
      consumPlinVolvo: b.plinVolvoDen > 0 ? b.plinVolvoNum / b.plinVolvoDen : 0,
      consumGolVolvo: b.golVolvoDen > 0 ? b.golVolvoNum / b.golVolvoDen : 0,
      condusPlinGits: b.fullDen > 0 ? b.fullNum / b.fullDen : 0,
      condusGolGits: b.empDen > 0 ? b.empNum / b.empDen : 0,
      tonajMediu: b.tonDen > 0 ? b.tonNum / b.tonDen : 0,
      medieScor: b.scorDen > 0 ? b.scorNum / b.scorDen : null,
    };
  });
}

export function computeAnaliza2Pairs(
  rows: ComputedVolvoRow[],
  driverDeptFilter: string = 'EXTERN',
  minKmAnaliza2: number = 10000,
  liquidatedDrivers?: LiquidatedDriverMap,
  registeredDrivers?: DriverDeptMap,
  excludedDrivers?: ExcludedDriverMap,
  state?: Pick<AppStorageState, 'gits' | 'fleet' | 'dept' | 'deptHistory' | 'normRules'>,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  truckDeptFilter: string = 'ALL',
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  disableComunitateDurationRule = DEFAULT_SETTINGS.disableComunitateDurationRule
): Analiza2Pair[] {
  const normalizedDriverFilter = driverDeptFilter
    ? normalizeDeptName(driverDeptFilter) || 'ALL'
    : 'ALL';
  const normalizedTruckFilter = truckDeptFilter
    ? normalizeDeptName(truckDeptFilter) || 'ALL'
    : 'ALL';

  const isDriverBaseEligible = (
    dk: string,
    fallbackDriverDept?: string
  ): boolean => {
    if (!dk) return false;
    if (liquidatedDrivers?.[dk]) return false;
    if (excludedDrivers?.[dk]) return false;
    const regDept = registeredDrivers?.[dk];
    if (registeredDrivers && !regDept) return false;
    const drvDept = normalizeDeptName(state?.dept?.[dk] || regDept || fallbackDriverDept);
    if (isAutoExclusionDept(drvDept) || isNonOperationalDept(drvDept)) return false;
    return true;
  };

  const resolveStateForWeights: Pick<AppStorageState, 'fleet' | 'dept' | 'deptHistory'> = {
    fleet: state?.fleet || {},
    dept: state?.dept || {},
    deptHistory: state?.deptHistory,
  };
  const weightIndex = buildVolvoDeptWeightIndex(
    state?.gits || [],
    resolveStateForWeights,
    comunitateMinDays,
    disableComunitateDurationRule
  );

  interface DriverMutableAcc {
    driverKey: string;
    displayName: string;
    volvoKm: number;
    scNum: number;
    scDen: number;
    wNum: number;
    wDen: number;
    gitsKm: number;
    gitsPrimEmpNum: number;
    gitsPrimEmpDen: number;
    gitsSecEmpNum: number;
    gitsSecEmpDen: number;
    gitsNormNum: number;
    gitsNormDen: number;
    fallbackEmpByPlate: Map<string, { val: number; km: number }>;
    fallbackNormByPlate: Map<string, { val: number; km: number }>;
    plateStats: Map<string, { volvoKm: number; gitsKm: number; an: number | null | undefined }>;
  }

  const accByDriver = new Map<string, DriverMutableAcc>();
  const ensureAcc = (dk: string, displayName: string): DriverMutableAcc => {
    let acc = accByDriver.get(dk);
    if (!acc) {
      acc = {
        driverKey: dk,
        displayName,
        volvoKm: 0,
        scNum: 0,
        scDen: 0,
        wNum: 0,
        wDen: 0,
        gitsKm: 0,
        gitsPrimEmpNum: 0,
        gitsPrimEmpDen: 0,
        gitsSecEmpNum: 0,
        gitsSecEmpDen: 0,
        gitsNormNum: 0,
        gitsNormDen: 0,
        fallbackEmpByPlate: new Map(),
        fallbackNormByPlate: new Map(),
        plateStats: new Map(),
      };
      accByDriver.set(dk, acc);
    } else if (!acc.displayName && displayName) {
      acc.displayName = displayName;
    }
    return acc;
  };

  // 1. Aggregate Volvo telemetry rows per driver
  for (const x of rows) {
    const pl = x.c.pl || plate(x.r.c);
    const fl = pl ? state?.fleet?.[pl] : undefined;
    if (fl && (fl.exclusDinCalcul || isAutoExclusionDept(fl.d))) continue;
    if (normalizedTruckFilter !== 'ALL') {
      const matchesMaster = normalizeDeptName(x.c.z) === normalizedTruckFilter;
      const matchesPlateGits =
        (pl && (weightIndex.plateWeights.get(pl)?.[normalizedTruckFilter] ?? 0) > 0) || false;
      if (!matchesMaster && !matchesPlateGits) continue;
    }

    const dk = norm(x.c.name);
    if (!isDriverBaseEligible(dk, x.c.at)) continue;

    const weights = resolveVolvoRowDeptWeights(x, weightIndex, resolveStateForWeights);
    const { share } = getDeptShareFromWeights(weights, normalizedDriverFilter);
    if (share <= 0) continue;

    const acc = ensureAcc(dk, x.c.name);
    const rKm = (x.r.d != null && x.r.d > 0 ? x.r.d : 0) * share;
    const wKm = rKm > 0 ? rKm : share;
    acc.volvoKm += rKm;

    if (x.c.sc != null && Number.isFinite(x.c.sc)) {
      acc.scNum += x.c.sc * wKm;
      acc.scDen += wKm;
    }
    if (x.c.W != null && Number.isFinite(x.c.W) && x.c.W > 0) {
      acc.wNum += x.c.W * wKm;
      acc.wDen += wKm;
    }

    const plateKey = pl || '—';
    const gKmSingle = x.c.km != null && x.c.km > 0 ? x.c.km * share : wKm;
    if (x.c.emp != null && Number.isFinite(x.c.emp) && x.c.emp > 0) {
      const prevF = acc.fallbackEmpByPlate.get(plateKey);
      if (!prevF || gKmSingle > prevF.km) {
        acc.fallbackEmpByPlate.set(plateKey, { val: x.c.emp, km: gKmSingle });
      }
    }
    if (x.c.V != null && Number.isFinite(x.c.V) && x.c.V > 0) {
      const prevN = acc.fallbackNormByPlate.get(plateKey);
      if (!prevN || gKmSingle > prevN.km) {
        acc.fallbackNormByPlate.set(plateKey, { val: x.c.V, km: gKmSingle });
      }
    }

    const prevPl = acc.plateStats.get(plateKey);
    if (prevPl) {
      prevPl.volvoKm += rKm;
      if (prevPl.an == null && x.c.an != null) prevPl.an = x.c.an;
    } else {
      acc.plateStats.set(plateKey, { volvoKm: rKm, gitsKm: 0, an: x.c.an });
    }
  }

  // 2. Aggregate full-period GITS trips directly (avoids double-counting & sums full year even if Volvo is partial)
  if (state?.gits && state.gits.length > 0) {
    const fullStateForResolve: AppStorageState = {
      gits: state.gits,
      volvo: [],
      fleet: state.fleet || {},
      dept: state.dept || {},
      deptHistory: state.deptHistory,
      normRules: state.normRules,
    };

    const workingGits = expandComunitateTripsByMonth(
      state.gits,
      fullStateForResolve,
      comunitateMinDays,
      disableComunitateDurationRule
    );

    for (const g of workingGits) {
      const pl = plate(g.a);
      const fl = pl ? state.fleet?.[pl] : undefined;
      if (fl && (fl.exclusDinCalcul || isAutoExclusionDept(fl.d))) continue;
      const truckDeptClean = normalizeDeptName(fl?.d);
      const tripDept = resolveGitsTripDept(
        g,
        fullStateForResolve,
        comunitateMinDays,
        disableComunitateDurationRule
      );
      if (isNonOperationalDept(tripDept)) continue;

      if (
        normalizedTruckFilter !== 'ALL' &&
        truckDeptClean !== normalizedTruckFilter &&
        tripDept !== normalizedTruckFilter
      ) {
        continue;
      }
      if (normalizedDriverFilter !== 'ALL' && tripDept !== normalizedDriverFilter) {
        continue;
      }

      const rawB = (g.b || '').trim();
      const rawC = (g.c || '').trim();
      const dkB = norm(rawB);
      const dkC = norm(rawC);

      const matchedDrivers: Array<{ dk: string; name: string; isPrimary: boolean }> = [];
      if (dkB && isDriverBaseEligible(dkB)) {
        matchedDrivers.push({ dk: dkB, name: rawB, isPrimary: true });
      }
      if (dkC && dkC !== dkB && isDriverBaseEligible(dkC)) {
        matchedDrivers.push({ dk: dkC, name: rawC, isPrimary: false });
      }
      if (matchedDrivers.length === 0) continue;

      const tripKm = g.km > 0 ? g.km : 0;
      const wKm = tripKm > 0 ? tripKm : 1;
      const empVal = resolveGitsEmptyConsumption(
        g,
        state.fleet,
        tonnageCoeff,
        state.normRules,
        tripDept,
        state.dept,
        state.deptHistory
      );
      const normVal = resolveTripNormConsumption(g, fullStateForResolve, tripDept);
      const plateKey = pl || '—';

      for (const { dk, name, isPrimary } of matchedDrivers) {
        const acc = ensureAcc(dk, name);
        acc.gitsKm += tripKm;
        if (empVal != null && Number.isFinite(empVal) && empVal > 0) {
          if (isPrimary) {
            acc.gitsPrimEmpNum += empVal * wKm;
            acc.gitsPrimEmpDen += wKm;
          } else {
            acc.gitsSecEmpNum += empVal * wKm;
            acc.gitsSecEmpDen += wKm;
          }
        }
        if (normVal != null && Number.isFinite(normVal) && normVal > 0) {
          acc.gitsNormNum += normVal * wKm;
          acc.gitsNormDen += wKm;
        }
        const prevPl = acc.plateStats.get(plateKey);
        if (prevPl) {
          prevPl.gitsKm += tripKm;
          if (prevPl.an == null && fl?.y != null) prevPl.an = fl.y;
        } else {
          acc.plateStats.set(plateKey, {
            volvoKm: 0,
            gitsKm: tripKm,
            an: fl?.y ?? null,
          });
        }
      }
    }
  }

  // Aggregate per driver across all matching trucks (km-weighted averages)
  interface DriverAggEntry {
    driverKey: string;
    numeSofer: string;
    primaryPlate: string;
    plateCount: number;
    anFabricatie: number | null | undefined;
    km: number;
    scorGeneral: number | null;
    consumVolvo: number | null;
    consumGits: number | null;
    consumNormat: number | null;
  }

  const aggregatedDrivers: DriverAggEntry[] = [];
  for (const acc of accByDriver.values()) {
    let primaryPlate = '—';
    let primaryAn: number | null | undefined = null;
    let bestVolvoKm = -1;
    let bestGitsKm = -1;
    for (const [pl, st] of acc.plateStats.entries()) {
      if (
        st.volvoKm > bestVolvoKm ||
        (st.volvoKm === bestVolvoKm && st.gitsKm > bestGitsKm)
      ) {
        bestVolvoKm = st.volvoKm;
        bestGitsKm = st.gitsKm;
        primaryPlate = pl;
        primaryAn = st.an;
      }
    }

    let consumGits: number | null = null;
    if (acc.gitsPrimEmpDen > 0) {
      consumGits = acc.gitsPrimEmpNum / acc.gitsPrimEmpDen;
    } else if (acc.gitsSecEmpDen > 0) {
      consumGits = acc.gitsSecEmpNum / acc.gitsSecEmpDen;
    } else if (acc.fallbackEmpByPlate.size > 0) {
      let fNum = 0;
      let fDen = 0;
      for (const item of acc.fallbackEmpByPlate.values()) {
        fNum += item.val * item.km;
        fDen += item.km;
      }
      if (fDen > 0) consumGits = fNum / fDen;
    }

    let consumNormat: number | null = null;
    if (acc.gitsNormDen > 0) {
      consumNormat = acc.gitsNormNum / acc.gitsNormDen;
    } else if (acc.fallbackNormByPlate.size > 0) {
      let nNum = 0;
      let nDen = 0;
      for (const item of acc.fallbackNormByPlate.values()) {
        nNum += item.val * item.km;
        nDen += item.km;
      }
      if (nDen > 0) consumNormat = nNum / nDen;
    }

    const totalKm = acc.volvoKm;

    aggregatedDrivers.push({
      driverKey: acc.driverKey,
      numeSofer: acc.displayName,
      primaryPlate,
      plateCount: acc.plateStats.size,
      anFabricatie: primaryAn,
      km: totalKm,
      scorGeneral: acc.scDen > 0 ? acc.scNum / acc.scDen : null,
      consumVolvo: acc.wDen > 0 ? acc.wNum / acc.wDen : null,
      consumGits,
      consumNormat,
    });
  }

  const yearSet = new Set<number>();
  for (const x of aggregatedDrivers) {
    if (x.anFabricatie != null && Number.isFinite(x.anFabricatie)) {
      yearSet.add(x.anFabricatie);
    }
  }
  const rankingYears = Array.from(yearSet).sort((a, b) => b - a);
  if (rankingYears.length === 0) {
    rankingYears.push(new Date().getFullYear());
  }

  const ok = (x: DriverAggEntry) => x.consumGits != null && x.consumNormat != null;
  const df = (x: DriverAggEntry) => (x.consumGits as number) - (x.consumNormat as number);
  const sc = (x: DriverAggEntry) => x.scorGeneral;

  const pickTop = (
    cond: (x: DriverAggEntry) => boolean,
    ord: (a: DriverAggEntry, b: DriverAggEntry) => number,
    lim: number | number[]
  ): Analiza2RowItem[] => {
    let collected: DriverAggEntry[] = [];
    const deptEligible = aggregatedDrivers.filter(
      (x) => x.km >= minKmAnaliza2 && cond(x)
    );

    rankingYears.forEach((y, k) => {
      const limit = Array.isArray(lim) ? (lim[k] !== undefined ? lim[k] : lim[lim.length - 1]) : lim;
      const matches = deptEligible
        .filter((x) => x.anFabricatie === y)
        .sort(ord)
        .slice(0, limit);
      collected = collected.concat(matches);
    });
    const nullMatches = deptEligible.filter((x) => x.anFabricatie == null).sort(ord).slice(0, 3);
    collected = collected.concat(nullMatches);

    return collected.map((x, idx) => ({
      nrCrt: idx + 1,
      numeSofer: x.numeSofer,
      nrCamion:
        x.plateCount > 1 ? `${x.primaryPlate} (+${x.plateCount - 1})` : x.primaryPlate,
      scorGeneral: x.scorGeneral,
      consumVolvo: x.consumVolvo,
      consumGits: x.consumGits,
      consumNormat: x.consumNormat,
      anFabricatie: x.anFabricatie,
      km: x.km,
    }));
  };

  return [
    {
      id: 'pair-1',
      leftTitle: 'top 3 in functie de an fabricatie cei mai buni PUNCTAJ+CONSUM',
      leftRows: pickTop(
        (x) => ok(x) && (sc(x) ?? -Infinity) >= 100 && (x.consumGits as number) <= (x.consumNormat as number) + 1,
        (a, b) => (a.consumGits as number) - (b.consumGits as number),
        [3, 3, 3, 3, 1, 1]
      ),
      rightTitle:
        'top slab 3 in functie de an fabricatie potrivit (INTRE 1 SI 2 LITRI DAR NOTA OK)',
      rightRows: pickTop(
        (x) => ok(x) && (sc(x) ?? -Infinity) >= 100 && df(x) >= 1 && df(x) <= 2,
        (a, b) => df(b) - df(a),
        3
      ),
    },
    {
      id: 'pair-2',
      leftTitle: 'top 3 in functie de an fabricatie cosumuri bune dar scor mic',
      leftRows: pickTop(
        (x) => ok(x) && sc(x) != null && (sc(x) as number) < 100 && df(x) <= 1,
        (a, b) => (a.consumGits as number) - (b.consumGits as number),
        3
      ),
      rightTitle:
        'top slab 3 in functie de an fabricatie slabuti (AU SUB 2 LITRI DIFERENTA DAR AU SI PUNTAJ MIC)',
      rightRows: pickTop(
        (x) =>
          ok(x) &&
          sc(x) != null &&
          (sc(x) as number) < 100 &&
          (x.consumGits as number) > 0 &&
          (x.consumNormat as number) > 0 &&
          df(x) >= 1 &&
          df(x) <= 2,
        (a, b) => (sc(a) ?? 0) - (sc(b) ?? 0),
        3
      ),
    },
    {
      id: 'pair-3',
      leftTitle: 'top 3 in functie de an fabricatie scor mare dar consum volvo mare',
      leftRows: pickTop(
        (x) => ok(x) && x.consumVolvo != null && df(x) >= 0 && df(x) <= 1,
        (a, b) => (b.consumVolvo ?? -Infinity) - (a.consumVolvo ?? -Infinity),
        3
      ),
      rightTitle: 'top slab 3 in functie de an fabricatie mare DE 2 LITRI',
      rightRows: pickTop(
        (x) => ok(x) && df(x) >= 2,
        (a, b) => df(b) - df(a),
        3
      ),
    },
  ];
}

export function getTruckState(
  pl: string,
  fleet: FleetTruckMap
): 'mis' | 'inc' | '' {
  const f = fleet[pl];
  if (!f) return 'mis';
  if (f.vanduta || f.exclusDinCalcul || isAutoExclusionDept(f.d)) return '';
  if (f.n == null || f.y == null || !f.d) return 'inc';
  return '';
}

export function getDriverState(
  normName: string,
  dept: DriverDeptMap,
  liquidatedDrivers?: LiquidatedDriverMap
): 'mis' | '' {
  if (liquidatedDrivers?.[normName]) return '';
  return dept[normName] ? '' : 'mis';
}

export function computeValidationIssues(state: AppStorageState): ValidationIssues {
  const missingTrucks = new Set<string>();
  const incompleteTrucks = new Set<string>();
  const missingDrivers = new Set<string>();

  for (const r of state.volvo) {
    const pl = plate(r.c);
    const fl = state.fleet[pl];
    if (fl?.exclusDinCalcul || isAutoExclusionDept(fl?.d)) continue;

    const ts = getTruckState(pl, state.fleet);
    if (ts === 'mis') missingTrucks.add(pl);
    else if (ts === 'inc') incompleteTrucks.add(pl);

    const k = norm(swap(r.b));
    if (
      !state.excludedDrivers?.[k] &&
      !isAutoExclusionDept(state.dept[k]) &&
      getDriverState(k, state.dept, state.liquidatedDrivers)
    ) {
      missingDrivers.add(k);
    }
  }

  return {
    missingTrucks: Array.from(missingTrucks).sort(),
    incompleteTrucks: Array.from(incompleteTrucks).sort(),
    missingDrivers: Array.from(missingDrivers).sort(),
  };
}

export function computeUnregisteredDriverSuggestions(
  state: AppStorageState
): UnregisteredDriverSuggestion[] {
  const acc = new Map<
    string,
    {
      trucks: Set<string>;
      deptWeights: Record<string, number>;
      kmVolvo: number;
      kmGits: number;
      inVolvo: boolean;
      inGits: boolean;
    }
  >();

  const ensureEntry = (k: string) => {
    let item = acc.get(k);
    if (!item) {
      item = {
        trucks: new Set<string>(),
        deptWeights: {},
        kmVolvo: 0,
        kmGits: 0,
        inVolvo: false,
        inGits: false,
      };
      acc.set(k, item);
    }
    return item;
  };

  for (const r of state.volvo) {
    const k = norm(swap(r.b));
    if (!k) continue;
    if (state.dept[k] || state.liquidatedDrivers?.[k] || state.excludedDrivers?.[k]) {
      continue;
    }
    const pl = plate(r.c);
    if (pl && state.fleet[pl]?.exclusDinCalcul) continue;
    const km = r.d ?? 0;
    const entry = ensureEntry(k);
    entry.inVolvo = true;
    entry.kmVolvo += km;
    if (pl) {
      entry.trucks.add(pl);
      const tDept = normalizeDeptName(state.fleet[pl]?.d || '') || 'EXTERN';
      entry.deptWeights[tDept] = (entry.deptWeights[tDept] || 0) + Math.max(km, 1);
    }
  }

  for (const g of state.gits) {
    const k = norm(g.b);
    if (!k) continue;
    if (state.dept[k] || state.liquidatedDrivers?.[k] || state.excludedDrivers?.[k]) {
      continue;
    }
    const pl = plate(g.a);
    if (pl && state.fleet[pl]?.exclusDinCalcul) continue;
    const km = g.km > 0 ? g.km : 0;
    const entry = ensureEntry(k);
    entry.inGits = true;
    entry.kmGits += km;
    if (pl) {
      entry.trucks.add(pl);
      const tDept = normalizeDeptName(state.fleet[pl]?.d || '') || 'EXTERN';
      entry.deptWeights[tDept] = (entry.deptWeights[tDept] || 0) + Math.max(km, 1);
    }
  }

  const results: UnregisteredDriverSuggestion[] = [];
  for (const [driverKey, entry] of acc.entries()) {
    const topDept =
      Object.entries(entry.deptWeights).sort((a, b) => b[1] - a[1])[0]?.[0] ||
      'EXTERN';
    const sources: ('Volvo' | 'GITS')[] = [];
    if (entry.inVolvo) sources.push('Volvo');
    if (entry.inGits) sources.push('GITS');

    results.push({
      driverKey,
      suggestedDept: topDept,
      trucks: Array.from(entry.trucks).sort(),
      kmVolvo: Math.round(entry.kmVolvo),
      kmGits: Math.round(entry.kmGits),
      sources,
    });
  }

  return results.sort(
    (a, b) =>
      Number(b.sources.includes('Volvo')) - Number(a.sources.includes('Volvo')) ||
      b.kmVolvo + b.kmGits - (a.kmVolvo + a.kmGits) ||
      a.driverKey.localeCompare(b.driverKey)
  );
}

function loadMirroredNormRules(): NormRulesConfig {
  try {
    const raw = localStorage.getItem(NORM_RULES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          years: Array.isArray(parsed.years)
            ? parsed.years.filter((y: unknown): y is number => typeof y === 'number' && Number.isFinite(y))
            : DEFAULT_NORM_RULES.years,
          rules:
            parsed.rules && typeof parsed.rules === 'object'
              ? parsed.rules
              : DEFAULT_NORM_RULES.rules,
          autoApply: typeof parsed.autoApply === 'boolean' ? parsed.autoApply : true,
        };
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_NORM_RULES;
}

const VOLVO_SUMMARY_LABELS = new Set([
  'TOTAL',
  'TOTAL GENERAL',
  'TOTALURI',
  'SUMA',
  'SUMAR',
  'REZUMAT',
  'MEDIA',
  'MEDIE',
  'SUBTOTAL',
  'GENERAL',
  'TOATE',
  'VEHICUL',
  'VEHICULE',
  'CAMION',
  'CAMIOANE',
]);

function isVolvoSummaryOrHeaderRow(bRaw: unknown, cRaw: unknown): boolean {
  const nc = norm(String(cRaw ?? ''));
  if (!nc) return true;
  if (
    VOLVO_SUMMARY_LABELS.has(nc) ||
    nc.startsWith('TOTAL ') ||
    nc.startsWith('SUBTOTAL ') ||
    nc.startsWith('GENERAL ') ||
    nc.includes('VEHICUL') ||
    nc.includes('INMATRICULARE')
  ) {
    return true;
  }
  const nb = norm(String(bRaw ?? ''));
  if (
    nb &&
    (VOLVO_SUMMARY_LABELS.has(nb) ||
      nb.startsWith('TOTAL ') ||
      nb.startsWith('SUBTOTAL '))
  ) {
    return true;
  }
  return false;
}

function getVolvoTelemetrySignature(v: VolvoRawRow): string {
  return [
    norm(v.b),
    plate(v.c),
    v.d ?? '',
    v.e ?? '',
    v.f ?? '',
    v.g ?? '',
    v.h ?? '',
    v.i ?? '',
    v.j ?? '',
    v.k ?? '',
    v.l ?? '',
    v.m ?? '',
    v.n ?? '',
    v.o ?? '',
    v.p ?? '',
  ].join('|');
}

export function sanitizeVolvoRecords(records: VolvoRawRow[]): VolvoRawRow[] {
  const cleaned: VolvoRawRow[] = [];
  const taggedSignatures = new Set<string>();

  for (const v of records) {
    if (!v || isVolvoSummaryOrHeaderRow(v.b, v.c)) continue;
    const km = v.d ?? 0;
    const l100 = v.l ?? 0;
    const nextRow: VolvoRawRow =
      km > 0 && l100 > 0
        ? {
            ...v,
            litriVolvoAbs: Math.round(((km * l100) / 100) * 10) / 10,
          }
        : v;
    if (nextRow.monthKey && (nextRow.d ?? 0) > 0) {
      taggedSignatures.add(getVolvoTelemetrySignature(nextRow));
    }
    cleaned.push(nextRow);
  }

  const deduped: VolvoRawRow[] = [];
  const seenKeys = new Set<string>();

  for (const v of cleaned) {
    const telSig = getVolvoTelemetrySignature(v);
    if (!v.monthKey && (v.d ?? 0) > 0 && taggedSignatures.has(telSig)) {
      continue;
    }
    const fullKey = `${v.monthKey || ''}|${telSig}`;
    if (seenKeys.has(fullKey)) continue;
    seenKeys.add(fullKey);
    deduped.push(v);
  }

  return deduped;
}

export function saveMirroredNormRules(rulesConfig: NormRulesConfig): void {
  try {
    localStorage.setItem(NORM_RULES_STORAGE_KEY, JSON.stringify(rulesConfig));
  } catch {
    // ignore quota errors
  }
}

export function loadStorageState(): { state: AppStorageState; hadStoredKey: boolean } {
  const mirroredRules = loadMirroredNormRules();
  const base: AppStorageState = {
    gits: [],
    volvo: [],
    fleet: {},
    dept: {},
    deptHistory: {},
    liquidatedDrivers: {},
    excludedDrivers: {},
    normRules: mirroredRules,
    customDepartments: [],
    monthlyFuelPrices: {},
    monthlyFinancials: {},
  };
  try {
    const rawPrimary = localStorage.getItem(STORAGE_KEY);
    const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    const raw = rawPrimary ?? rawLegacy;
    if (raw) {
      const parsed = JSON.parse(raw);
      const parsedNormRules =
        parsed.normRules && typeof parsed.normRules === 'object'
          ? {
              years: Array.isArray(parsed.normRules.years)
                ? parsed.normRules.years
                : mirroredRules.years,
              rules:
                parsed.normRules.rules && typeof parsed.normRules.rules === 'object'
                  ? parsed.normRules.rules
                  : mirroredRules.rules,
              autoApply:
                typeof parsed.normRules.autoApply === 'boolean'
                  ? parsed.normRules.autoApply
                  : true,
            }
          : mirroredRules;
      const parsedFleet = parsed.fleet && typeof parsed.fleet === 'object' ? parsed.fleet : {};
      const parsedCustom = Array.isArray(parsed.customDepartments)
        ? parsed.customDepartments.filter((x: unknown): x is string => typeof x === 'string')
        : [];
      const syncedRules =
        Object.keys(parsedFleet).length > 0
          ? deriveNormRulesFromFleet(parsedFleet, parsedNormRules, 'missing_only').normRules
          : parsedNormRules;
      const syncedCustom = syncCustomDepartmentsFromFleet(parsedFleet, parsedCustom);
      return {
        state: {
          gits: Array.isArray(parsed.gits) ? parsed.gits : [],
          volvo: sanitizeVolvoRecords(Array.isArray(parsed.volvo) ? parsed.volvo : []),
          fleet: parsedFleet,
          dept: parsed.dept && typeof parsed.dept === 'object' ? parsed.dept : {},
          deptHistory:
            parsed.deptHistory && typeof parsed.deptHistory === 'object'
              ? parsed.deptHistory
              : {},
          liquidatedDrivers:
            parsed.liquidatedDrivers && typeof parsed.liquidatedDrivers === 'object'
              ? parsed.liquidatedDrivers
              : {},
          excludedDrivers:
            parsed.excludedDrivers && typeof parsed.excludedDrivers === 'object'
              ? parsed.excludedDrivers
              : {},
          normRules: syncedRules,
          customDepartments: syncedCustom,
          monthlyFuelPrices: sanitizeMonthlyFuelPrices(parsed.monthlyFuelPrices),
          monthlyFinancials: sanitizeMonthlyFinancials(parsed.monthlyFinancials),
        },
        hadStoredKey: true,
      };
    }
  } catch {
    // ignore storage parse error
  }
  return { state: base, hadStoredKey: false };
}

export function saveStorageState(state: AppStorageState): boolean {
  if (state.normRules) {
    saveMirroredNormRules(state.normRules);
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function countDriverTruckTripMismatches(state: AppStorageState): number {
  let count = 0;
  for (const g of state.gits) {
    if (g.calcDept && !isNonOperationalDept(g.calcDept)) continue;
    const dKey = norm(g.b);
    const pl = plate(g.a);
    if (!dKey || !pl) continue;
    if (
      state.liquidatedDrivers?.[dKey] ||
      state.excludedDrivers?.[dKey] ||
      isAutoExclusionDept(state.dept[dKey])
    ) {
      continue;
    }
    const fl = state.fleet[pl];
    if (!fl || fl.vanduta || fl.exclusDinCalcul || isAutoExclusionDept(fl.d)) continue;
    const truckDept = normalizeDeptName(fl.d);
    if (!truckDept || isNonOperationalDept(truckDept)) continue;
    const tripYmd = parseGitsDateYmd(g.dp) || parseGitsDateYmd(g.ds) || '';
    const driverDept = normalizeDeptName(
      tripYmd
        ? resolveDriverDeptAtDate(dKey, tripYmd, state.dept, state.deptHistory)
        : state.dept[dKey]
    );
    if (!driverDept || isNonOperationalDept(driverDept)) continue;
    if (driverDept !== truckDept) {
      count++;
    }
  }
  return count;
}

export function detectDriverTruckDeptChanges(
  nextState: AppStorageState,
  prevState?: AppStorageState,
  dismissedIds?: Set<string>,
  options?: { scanExistingTrips?: boolean }
): DriverDeptChangePrompt[] {
  const prompts = new Map<string, DriverDeptChangePrompt>();
  const todayYmd = new Date().toISOString().slice(0, 10);
  const scanExistingTrips = Boolean(options?.scanExistingTrips);

  const prevGitsSigs = new Set<string>();
  if (prevState) {
    for (const g of prevState.gits) {
      prevGitsSigs.add(getGitsTripSignature(g));
    }
  }

  const prevLatestTruckByDriver = new Map<string, { plate: string; ms: number }>();
  if (prevState) {
    for (const g of prevState.gits) {
      const dKey = norm(g.b);
      const pl = plate(g.a);
      if (!dKey || !pl) continue;
      const ms = parseGitsDateMs(g.dp || g.ds) ?? 0;
      const cur = prevLatestTruckByDriver.get(dKey);
      if (!cur || ms >= cur.ms) {
        prevLatestTruckByDriver.set(dKey, { plate: pl, ms });
      }
    }
    for (const v of prevState.volvo) {
      const dKey = norm(swap(v.b));
      const pl = plate(v.c);
      if (!dKey || !pl || prevLatestTruckByDriver.has(dKey)) continue;
      prevLatestTruckByDriver.set(dKey, { plate: pl, ms: 0 });
    }
  }

  // Group GITS trips chronologically by driver
  const tripsByDriver = new Map<string, { g: GitsRecord; ms: number; pl: string; isNew: boolean }[]>();
  for (const g of nextState.gits) {
    const dKey = norm(g.b);
    const pl = plate(g.a);
    if (!dKey || !pl) continue;
    if (
      nextState.liquidatedDrivers?.[dKey] ||
      nextState.excludedDrivers?.[dKey] ||
      isAutoExclusionDept(nextState.dept[dKey])
    ) {
      continue;
    }
    const fl = nextState.fleet[pl];
    if (fl && (fl.vanduta || fl.exclusDinCalcul || isAutoExclusionDept(fl.d))) {
      continue;
    }
    const ms = parseGitsDateMs(g.dp || g.ds) ?? 0;
    const isNew = scanExistingTrips
      ? true
      : prevState
        ? !prevGitsSigs.has(getGitsTripSignature(g))
        : true;
    let list = tripsByDriver.get(dKey);
    if (!list) {
      list = [];
      tripsByDriver.set(dKey, list);
    }
    list.push({ g, ms, pl, isNew });
  }

  for (const [dKey, list] of tripsByDriver.entries()) {
    list.sort((a, b) => a.ms - b.ms);
    let lastPlate = !scanExistingTrips ? prevLatestTruckByDriver.get(dKey)?.plate || '' : '';

    for (const item of list) {
      const { g, pl, isNew } = item;
      const truckDept = normalizeDeptName(nextState.fleet[pl]?.d);
      const prevPlate = lastPlate;
      lastPlate = pl;

      if (!isNew) continue;
      if (g.calcDept && !isNonOperationalDept(g.calcDept)) continue;
      if (!truckDept || isNonOperationalDept(truckDept)) continue;

      const tripYmd = parseGitsDateYmd(g.dp) || parseGitsDateYmd(g.ds) || todayYmd;
      const resolvedDriverDept = normalizeDeptName(
        resolveDriverDeptAtDate(dKey, tripYmd, nextState.dept, nextState.deptHistory)
      );
      const prevTruckDept = prevPlate ? normalizeDeptName(nextState.fleet[prevPlate]?.d) : '';

      const isSwitch = Boolean(prevPlate && prevPlate !== pl);
      const hasDriverMismatch =
        Boolean(resolvedDriverDept) &&
        !isNonOperationalDept(resolvedDriverDept) &&
        resolvedDriverDept !== truckDept;
      const hasPrevTruckMismatch =
        !resolvedDriverDept &&
        isSwitch &&
        Boolean(prevTruckDept) &&
        !isNonOperationalDept(prevTruckDept) &&
        prevTruckDept !== truckDept;

      if (!hasDriverMismatch && !hasPrevTruckMismatch) continue;

      const effectiveFromDept = hasDriverMismatch ? resolvedDriverDept : prevTruckDept;
      const tripKey = getGitsTripSignature(g);
      const promptId = `${dKey}|${effectiveFromDept}|${truckDept}|${pl}|${tripKey}`;
      if (dismissedIds?.has(promptId)) continue;

      const tripDateLabel =
        g.dp && g.ds && g.dp !== g.ds ? `${g.dp} → ${g.ds}` : g.ds || g.dp || tripYmd;
      const fl = nextState.fleet[pl];
      const driverNormL100 = lookupNormForDeptOnTruck(
        fl,
        effectiveFromDept,
        nextState.normRules,
        nextState.fleet
      );
      const truckNormL100 = lookupNormForDeptOnTruck(
        fl,
        truckDept,
        nextState.normRules,
        nextState.fleet
      );

      if (!prompts.has(tripKey)) {
        prompts.set(tripKey, {
          id: promptId,
          kind: isSwitch ? 'truck_switch' : 'trip_mismatch',
          driverKey: dKey,
          prevPlate: prevPlate || pl,
          newPlate: pl,
          fromDept: effectiveFromDept,
          toDept: truckDept,
          effectiveDate: tripYmd,
          tripKey,
          tripDateLabel,
          tripKm: g.km || 0,
          driverNormL100,
          truckNormL100,
        });
      }
    }
  }

  // Also check newly imported Volvo rows
  if (prevState && !scanExistingTrips) {
    const prevVolvoSigs = new Set(
      prevState.volvo.map((v) => `${norm(v.b)}|${plate(v.c)}|${v.d ?? ''}|${v.z}`)
    );
    for (const v of nextState.volvo) {
      const sig = `${norm(v.b)}|${plate(v.c)}|${v.d ?? ''}|${v.z}`;
      if (prevVolvoSigs.has(sig)) continue;
      const dKey = norm(swap(v.b));
      const pl = plate(v.c);
      if (!dKey || !pl) continue;
      if (
        nextState.liquidatedDrivers?.[dKey] ||
        nextState.excludedDrivers?.[dKey] ||
        isAutoExclusionDept(nextState.dept[dKey])
      ) {
        continue;
      }
      const prevPlate = prevLatestTruckByDriver.get(dKey)?.plate || '';
      if (!prevPlate || prevPlate === pl) continue;

      const fl = nextState.fleet[pl];
      if (fl && (fl.vanduta || fl.exclusDinCalcul || isAutoExclusionDept(fl.d))) continue;
      const truckDept = normalizeDeptName(fl?.d);
      if (!truckDept || isNonOperationalDept(truckDept)) continue;

      const currentDriverDept = normalizeDeptName(nextState.dept[dKey]);
      const prevTruckDept = normalizeDeptName(nextState.fleet[prevPlate]?.d);
      const effectiveFromDept =
        currentDriverDept && !isNonOperationalDept(currentDriverDept)
          ? currentDriverDept
          : prevTruckDept;

      if (!effectiveFromDept || isNonOperationalDept(effectiveFromDept)) continue;
      if (effectiveFromDept === truckDept) continue;

      const promptId = `${dKey}|${effectiveFromDept}|${truckDept}|${pl}|${todayYmd}`;
      if (dismissedIds?.has(promptId)) continue;

      const dedupKey = `volvo|${dKey}|${pl}|${truckDept}`;
      if (!prompts.has(dedupKey)) {
        prompts.set(dedupKey, {
          id: promptId,
          kind: 'truck_switch',
          driverKey: dKey,
          prevPlate,
          newPlate: pl,
          fromDept: effectiveFromDept,
          toDept: truckDept,
          effectiveDate: todayYmd,
          driverNormL100: lookupNormForDeptOnTruck(
            fl,
            effectiveFromDept,
            nextState.normRules,
            nextState.fleet
          ),
          truckNormL100: lookupNormForDeptOnTruck(
            fl,
            truckDept,
            nextState.normRules,
            nextState.fleet
          ),
        });
      }
    }
  }

  return Array.from(prompts.values()).sort((a, b) =>
    b.effectiveDate.localeCompare(a.effectiveDate) || a.driverKey.localeCompare(b.driverKey)
  );
}

export async function fetchDefaultGitsCsv(): Promise<GitsRecord[]> {
  const res = await fetch(INITIAL_CSV_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const wb = XLSX.read(text, { type: 'string', raw: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return [];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    raw: true,
  });
  return parseGitsMatrix(rows);
}

function findHeaderRow(rows: unknown[][], key: string): number {
  return rows.findIndex((r) =>
    Array.isArray(r) && r.some((c) => c != null && norm(c).includes(key))
  );
}

async function readWorkbookSheet(
  file: File,
  preferredNames: string[]
): Promise<{ rows: unknown[][]; sheetName: string }> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const upperTargets = preferredNames.map((p) => p.trim().toUpperCase());
  const sheetName =
    wb.SheetNames.find((x) => upperTargets.includes(x.trim().toUpperCase())) ||
    wb.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
    header: 1,
    defval: null,
    raw: true,
  });
  return { rows, sheetName };
}

function resolveGitsColumnIndices(headerRow: unknown[]): {
  a: number;
  b: number;
  c: number;
  dp: number;
  ds: number;
  km: number;
  l: number;
  full: number;
  emp: number;
  t: number;
  tara: number;
} {
  const headers = headerRow.map((cell) => norm(cell));
  const used = new Set<number>();

  const claim = (predicate: (h: string) => boolean): number => {
    const idx = headers.findIndex((h, i) => !used.has(i) && h && predicate(h));
    if (idx >= 0) used.add(idx);
    return idx;
  };

  // Detect optional Tara column first so inserting it anywhere doesn't shift fixed positions
  const idxTara = claim(
    (h) =>
      h === 'TARA' ||
      h === 'TARI' ||
      /\bTAR[AI]\b/.test(h) ||
      h.includes('COUNTRY') ||
      h === 'DESTINATIE' ||
      h.includes('TARA DEST')
  );

  let idxA = claim((h) => h.includes('INMATRICULARE') || h === 'CAMION' || h === 'VEHICUL');
  let idxB = claim(
    (h) => (h === 'SOFER' || h.includes('SOFER')) && !h.includes('REZERV')
  );
  let idxC = claim((h) => h.includes('REZERV'));
  let idxDp = claim((h) => h.includes('PLECAR') || h.startsWith('DATA P'));
  let idxDs = claim((h) => h.includes('SOSIR') || h.startsWith('DATA S'));
  let idxKm = claim(
    (h) =>
      (h === 'KM' || h.includes('KM PARCURS') || (h.includes('KM') && !h.includes('TONAJ') && !h.includes('100')))
  );
  let idxL = claim((h) => h.includes('LITRI') || (h.includes('CONSUMAT') && !h.includes('PLIN') && !h.includes('GOL')));
  let idxFull = claim((h) => h.includes('PLIN'));
  let idxEmp = claim((h) => h.includes('GOL'));
  let idxT = claim((h) => h.includes('TONAJ') || h.includes('TONE'));

  // Positional fallback skipping idxTara if any legacy header wasn't matched verbatim
  const nextFree = (preferred: number): number => {
    if (preferred >= 0 && !used.has(preferred)) {
      used.add(preferred);
      return preferred;
    }
    for (let i = 0; i < Math.max(headers.length, 11); i++) {
      if (!used.has(i)) {
        used.add(i);
        return i;
      }
    }
    return preferred >= 0 ? preferred : 0;
  };

  if (idxA < 0) idxA = nextFree(0);
  if (idxB < 0) idxB = nextFree(1);
  if (idxC < 0) idxC = nextFree(2);
  if (idxDp < 0) idxDp = nextFree(3);
  if (idxDs < 0) idxDs = nextFree(4);
  if (idxKm < 0) idxKm = nextFree(5);
  if (idxL < 0) idxL = nextFree(6);
  if (idxFull < 0) idxFull = nextFree(7);
  if (idxEmp < 0) idxEmp = nextFree(8);
  if (idxT < 0) idxT = nextFree(9);

  return {
    a: idxA,
    b: idxB,
    c: idxC,
    dp: idxDp,
    ds: idxDs,
    km: idxKm,
    l: idxL,
    full: idxFull,
    emp: idxEmp,
    t: idxT,
    tara: idxTara,
  };
}

function parseGitsMatrix(rows: unknown[][]): GitsRecord[] {
  const h = findHeaderRow(rows, 'INMATRICULARE');
  if (h < 0) return [];
  const cols = resolveGitsColumnIndices(rows[h] || []);
  const out: GitsRecord[] = [];
  for (const r of rows.slice(h + 1)) {
    if (!r || !r[cols.a]) continue;
    const pl = String(r[cols.a]).trim();
    if (!pl || norm(pl) === 'TOTAL' || norm(pl) === 'TOTAL GENERAL') continue;
    const rec: GitsRecord = {
      a: pl,
      b: String(r[cols.b] ?? '').trim(),
      c: String(r[cols.c] ?? '').trim(),
      dp: formatGitsDateValue(r[cols.dp]),
      ds: formatGitsDateValue(r[cols.ds]),
      km: parseNum(r[cols.km]) || 0,
      l: parseNum(r[cols.l]) || 0,
      full: parseNum(r[cols.full]),
      emp: parseNum(r[cols.emp]),
      t: parseNum(r[cols.t]) || 0,
    };
    if (cols.tara >= 0) {
      rec.tara = String(r[cols.tara] ?? '')
        .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
        .trim();
    }
    out.push(rec);
  }
  return out;
}

export async function detectWorkbookSheets(file: File): Promise<DetectedWorkbookSheets> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const matched: DetectedWorkbookSheets['matched'] = {};

  for (const name of wb.SheetNames) {
    const nName = norm(name);
    if (!matched.gits && (nName === 'GITS' || nName === 'FOI PARCURS' || nName === 'FOI DE PARCURS')) {
      matched.gits = name;
    } else if (
      !matched.volvo &&
      (nName === 'IMPORT VOLVO' || nName === 'VOLVO' || nName === 'TELEMATICA' || nName === 'TELEMATICA')
    ) {
      matched.volvo = name;
    } else if (!matched.camioane && (nName === 'CAMIOANE' || nName === 'MASINI')) {
      matched.camioane = name;
    } else if (!matched.soferi && nName === 'SOFERI') {
      matched.soferi = name;
    }
  }

  if (!matched.gits) {
    for (const name of wb.SheetNames) {
      if (
        name === matched.volvo ||
        name === matched.camioane ||
        name === matched.soferi
      ) {
        continue;
      }
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], {
        header: 1,
        defval: null,
        raw: true,
      });
      if (findHeaderRow(rows, 'INMATRICULARE') >= 0) {
        matched.gits = name;
        break;
      }
    }
  }

  return {
    allSheetNames: wb.SheetNames,
    matched,
  };
}

function importGitsFromRows(
  rows: unknown[][],
  sheetName: string,
  mode: 'add' | 'rep',
  existing: GitsRecord[]
): { gits: GitsRecord[]; message: string; error?: string } {
  const h = findHeaderRow(rows, 'INMATRICULARE');
  if (h < 0) {
    return {
      gits: existing,
      message: '',
      error: `Foaia ${sheetName}: nu găsesc coloana „Nr inmatriculare”.`,
    };
  }
  const out = parseGitsMatrix(rows);
  const key = (g: GitsRecord) =>
    [
      plate(g.a),
      norm(g.b),
      g.dp,
      g.ds,
      Math.round((g.km || 0) * 100),
      Math.round((g.l || 0) * 100),
    ].join('|');

  if (mode === 'add') {
    const nextExisting = existing.map((item) => ({ ...item }));
    const existingIdxByKey = new Map<string, number>();
    nextExisting.forEach((g, idx) => {
      const k = key(g);
      if (!existingIdxByKey.has(k)) existingIdxByKey.set(k, idx);
    });
    const added: GitsRecord[] = [];
    let enrichedTaraCount = 0;

    for (const g of out) {
      const k = key(g);
      const existingIdx = existingIdxByKey.get(k);
      if (existingIdx != null) {
        if (
          existingIdx >= 0 &&
          g.tara !== undefined &&
          nextExisting[existingIdx].tara !== g.tara
        ) {
          nextExisting[existingIdx].tara = g.tara;
          enrichedTaraCount++;
        }
        continue;
      }
      existingIdxByKey.set(k, -1);
      added.push(g);
    }

    const taraNote =
      enrichedTaraCount > 0 ? `, ${enrichedTaraCount} actualizate cu Țară` : '';
    return {
      gits: nextExisting.concat(added),
      message: `GITS (${sheetName}): adăugate ${added.length} curse (${out.length - added.length} duplicate ignorate${taraNote}).`,
    };
  }

  return {
    gits: out,
    message: `GITS (${sheetName}): înlocuit cu ${out.length} curse.`,
  };
}

export function parseMonthKeyFromString(raw: unknown): string | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number') {
    if (raw >= 1 && raw <= 12) {
      return `2026-${String(Math.round(raw)).padStart(2, '0')}`;
    }
    if (raw >= 25000 && raw <= 80000) {
      const utcDays = Math.floor(raw - 25569);
      const d = new Date(utcDays * 86400 * 1000);
      if (!Number.isNaN(d.getTime())) {
        const yyyy = d.getUTCFullYear();
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        return `${yyyy}-${mm}`;
      }
    }
  }
  const str = String(raw).trim();
  if (/^(0?[1-9]|1[0-2])$/.test(str)) {
    return `2026-${String(Number(str)).padStart(2, '0')}`;
  }
  // Match YYYY-MM or YYYY.MM or YYYY/MM
  const ymd = str.match(/\b(20\d{2})[-/. ](0?[1-9]|1[0-2])\b/);
  if (ymd) {
    return `${ymd[1]}-${String(Number(ymd[2])).padStart(2, '0')}`;
  }
  // Match DD.MM.YYYY or MM.YYYY or MM/YYYY
  const mmy = str.match(/\b(0?[1-9]|1[0-2])[-/. ](20\d{2})\b/);
  if (mmy) {
    return `${mmy[2]}-${String(Number(mmy[1])).padStart(2, '0')}`;
  }
  const n = norm(str);
  const yearMatch = n.match(/20\d{2}/);
  const year = yearMatch ? yearMatch[0] : '2026';

  const lunaMatch = n.match(/\b(?:LUNA|L)[.\s_-]*(0?[1-9]|1[0-2])\b/);
  if (lunaMatch) {
    return `${year}-${String(Number(lunaMatch[1])).padStart(2, '0')}`;
  }

  let mNum = 0;
  if (n.includes('IAN') || n.includes('JAN')) mNum = 1;
  else if (n.includes('FEB')) mNum = 2;
  else if (n.includes('MAR')) mNum = 3;
  else if (n.includes('APR')) mNum = 4;
  else if (n.includes('MAI') || n.includes('MAY')) mNum = 5;
  else if (n.includes('IUN') || n.includes('JUN')) mNum = 6;
  else if (n.includes('IUL') || n.includes('JUL')) mNum = 7;
  else if (n.includes('AUG')) mNum = 8;
  else if (n.includes('SEP')) mNum = 9;
  else if (n.includes('OCT') || n.includes('OKT')) mNum = 10;
  else if (n.includes('NOI') || n.includes('NOV')) mNum = 11;
  else if (n.includes('DEC')) mNum = 12;

  if (mNum > 0) {
    return `${year}-${String(mNum).padStart(2, '0')}`;
  }
  return null;
}

export function parseMonthKeyFromSheetName(sheetName: string): string | null {
  return parseMonthKeyFromString(sheetName);
}

function importVolvoFromRows(
  rows: unknown[][],
  sheetName: string,
  mode: 'add' | 'rep',
  currentState: AppStorageState,
  overrideMonthKey?: string
): {
  volvo: VolvoRawRow[];
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  message: string;
  error?: string;
} {
  let h = findHeaderRow(rows, 'VEHICUL');
  if (h < 0) h = findHeaderRow(rows, 'CAMION');
  if (h < 0) h = findHeaderRow(rows, 'SOFER');
  if (h < 0) h = findHeaderRow(rows, 'CONDUS');
  if (h < 0) h = findHeaderRow(rows, 'KM');
  if (h < 0) h = 0;

  const H = (rows[h] || []).map(norm);
  let c = H.findIndex(
    (x) =>
      x.includes('VEHICUL') ||
      x.includes('CAMION') ||
      x.includes('INMATRICULARE') ||
      x === 'NR' ||
      x === 'AUTO'
  );
  if (c < 0) c = 2;
  const col = (t: string) => H.indexOf(t);

  const cN = col('CONSUM GOL NORMAT');
  const cY = col('AN FABRICARIE') >= 0 ? col('AN FABRICARIE') : col('AN FABRICATIE');
  const cZ = col('DEPARTAMENT');
  const cT = col('DEPARTAMENT SOFER');
  const colLuna = H.findIndex(
    (x) =>
      x === 'LUNA' ||
      x === 'LUNA VOLVO' ||
      x === 'LUNA/AN' ||
      x === 'LUNA / AN' ||
      x === 'PERIOADA' ||
      x === 'DATA'
  );

  const nextVolvo: VolvoRawRow[] = mode === 'rep' ? [] : [...currentState.volvo];
  const nextFleet: FleetTruckMap = { ...currentState.fleet };
  const nextDept: DriverDeptMap = { ...currentState.dept };

  const getVolvoDedupeKey = (v: VolvoRawRow, month: string | undefined) =>
    `${month || ''}|${getVolvoTelemetrySignature(v)}`;

  const seen = new Set(
    nextVolvo.map((k) => getVolvoDedupeKey(k, k.monthKey))
  );
  const untaggedIndexBySig = new Map<string, number>();
  nextVolvo.forEach((k, idx) => {
    if (!k.monthKey && (k.d ?? 0) > 0) {
      const sig = getVolvoTelemetrySignature(k);
      if (!untaggedIndexBySig.has(sig)) untaggedIndexBySig.set(sig, idx);
    }
  });
  const id = Date.now();
  let add = 0;
  let dup = 0;

  const numKeys = [
    'd',
    'e',
    'f',
    'g',
    'h',
    'i',
    'j',
    'k',
    'l',
    'm',
    'n',
    'o',
    'p',
  ] as const;

  for (const r of rows.slice(h + 1)) {
    if (!r || !r[c] || parseNum(r[c + 1]) == null) continue;
    if (isVolvoSummaryOrHeaderRow(r[c - 1], r[c])) continue;
    const valQ =
      colLuna >= 0 && r[colLuna] !== undefined && r[colLuna] !== null && String(r[colLuna]).trim() !== ''
        ? r[colLuna]
        : r[16] !== undefined && r[16] !== null && String(r[16]).trim() !== ''
          ? r[16]
          : r[c + 14];
    const monthFromQ = parseMonthKeyFromString(valQ);
    const rowMonth = monthFromQ || (colLuna >= 0 ? parseMonthKeyFromString(r[colLuna]) : null);
    const effectiveMonthKey =
      rowMonth ||
      (overrideMonthKey ? overrideMonthKey : undefined) ||
      parseMonthKeyFromSheetName(sheetName) ||
      undefined;

    const o: VolvoRawRow = {
      b: String(r[c - 1] ?? '').trim(),
      c: String(r[c]).trim(),
      z: id,
      monthKey: effectiveMonthKey,
      litriVolvoAbs: null,
      d: null,
      e: null,
      f: null,
      g: null,
      h: null,
      i: null,
      j: null,
      k: null,
      l: null,
      m: null,
      n: null,
      o: null,
      p: null,
    };
    numKeys.forEach((k, i) => {
      o[k] = parseNum(r[c + 1 + i]);
    });

    // Formula requested by user:
    // Litri consumati = (KM de pe coloana D * coloana L / 100) (coloana K este deja inclusa in coloana L)
    const kmD = o.d ?? 0;
    const l100L = o.l ?? 0;
    const calcLitri = kmD > 0 && l100L > 0 ? (kmD * l100L) / 100 : null;
    o.litriVolvoAbs = calcLitri != null ? Math.round(calcLitri * 10) / 10 : null;

    const telSig = getVolvoTelemetrySignature(o);
    const rowKey = getVolvoDedupeKey(o, effectiveMonthKey);
    if (seen.has(rowKey)) {
      dup++;
      continue;
    }
    if (!effectiveMonthKey && kmD > 0) {
      // Check if an identical tagged row already exists so an untagged re-import never doubles KM
      const taggedAlreadyExists = nextVolvo.some(
        (existing) => Boolean(existing.monthKey) && getVolvoTelemetrySignature(existing) === telSig
      );
      if (taggedAlreadyExists) {
        dup++;
        continue;
      }
    }
    if (effectiveMonthKey && kmD > 0 && untaggedIndexBySig.has(telSig)) {
      const legacyIdx = untaggedIndexBySig.get(telSig)!;
      const legacyRow = nextVolvo[legacyIdx];
      nextVolvo[legacyIdx] = { ...legacyRow, monthKey: effectiveMonthKey };
      seen.add(rowKey);
      untaggedIndexBySig.delete(telSig);
      dup++;
      continue;
    }
    seen.add(rowKey);
    if (!effectiveMonthKey && kmD > 0 && !untaggedIndexBySig.has(telSig)) {
      untaggedIndexBySig.set(telSig, nextVolvo.length);
    }
    nextVolvo.push(o);
    add++;

    const pl = plate(o.c);
    const fl = { ...(nextFleet[pl] || {}) };
    if (cN >= 0 && parseNum(r[cN]) != null && fl.n == null) fl.n = parseNum(r[cN]);
    if (cY >= 0 && parseNum(r[cY]) != null && fl.y == null) fl.y = parseNum(r[cY]);
    if (cZ >= 0 && r[cZ] && !fl.d) fl.d = String(r[cZ]).trim().toUpperCase();
    if (fl.n == null && currentState.normRules?.autoApply) {
      const autoN = resolveAutoNormForTruck(fl.y, fl.d, currentState.normRules);
      if (autoN != null) fl.n = autoN;
    }
    nextFleet[pl] = fl;

    if (cT >= 0 && r[cT]) {
      const dName = norm(swap(o.b));
      if (dName && !nextDept[dName]) nextDept[dName] = String(r[cT]).trim().toUpperCase();
    }
  }

  return {
    volvo: nextVolvo,
    fleet: nextFleet,
    dept: nextDept,
    message: `TELEMATICĂ (${sheetName}): ${
      mode === 'rep' ? 'înlocuit cu ' : 'adăugate '
    }${add} rânduri${dup ? ` (${dup} duplicate ignorate)` : ''}.`,
  };
}

function parseOptionalBoolCell(raw: unknown): boolean | undefined {
  if (raw === true || raw === 1) return true;
  if (raw === false || raw === 0) return false;
  if (raw == null) return undefined;
  const s = cleanDeptTokenForMatch(raw);
  if (!s) return undefined;
  if (s === 'DA' || s === 'YES' || s === 'TRUE' || s === '1' || s === 'X') return true;
  if (s === 'NU' || s === 'NO' || s === 'FALSE' || s === '0') return false;
  return undefined;
}

function normalizeHeaderForCamioane(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[._/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCamioaneMatrix(rows: unknown[][]): FleetTruckMap {
  const parsed: FleetTruckMap = {};
  if (!rows || rows.length === 0) return parsed;

  let headerIdx = -1;
  let plateCol = 0;
  let yearCol = 1;
  let normCol = 2;
  let deptCol = 3;
  let altCol = -1;
  let soldCol = -1;
  let exclCol = -1;

  const scanLimit = Math.min(rows.length, 15);
  for (let i = 0; i < scanLimit; i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    const hdrs = r.map(normalizeHeaderForCamioane);
    const pIdx = hdrs.findIndex(
      (h) =>
        h.includes('INMATRICULARE') ||
        h === 'NR CAMION' ||
        h === 'CAMION' ||
        h === 'VEHICUL' ||
        h === 'VEHICULE' ||
        h === 'MASINA' ||
        h === 'AUTO'
    );
    if (pIdx < 0) continue;
    const yIdx = hdrs.findIndex((h) => h === 'AN' || h.startsWith('AN '));
    const nIdx = hdrs.findIndex(
      (h) => h.includes('NORMAT') || h === 'CONSUM' || h.includes('CONSUM NORMAT')
    );
    const dIdx = hdrs.findIndex((h) => h.includes('DEPARTAMENT') || h === 'DEPT');
    if (yIdx < 0 && nIdx < 0 && dIdx < 0) continue;

    headerIdx = i;
    plateCol = pIdx;
    yearCol = yIdx >= 0 ? yIdx : pIdx + 1;
    normCol = nIdx >= 0 ? nIdx : pIdx + 2;
    deptCol = dIdx >= 0 ? dIdx : pIdx + 3;
    altCol = hdrs.findIndex((h) => h.includes('ALT CONSUM') || h === 'ALT');
    soldCol = hdrs.findIndex((h) => h.includes('VANDUT'));
    exclCol = hdrs.findIndex((h) => h.includes('EXCLUS'));
    break;
  }

  const dataRows = headerIdx >= 0 ? rows.slice(headerIdx + 1) : rows;
  dataRows.forEach((r) => {
    if (!Array.isArray(r) || r[plateCol] == null) return;
    const rawPlateCell = normalizeHeaderForCamioane(r[plateCol]);
    if (rawPlateCell === 'TOTAL' || rawPlateCell.startsWith('NR INMATRICULARE')) return;
    const pl = plate(r[plateCol]);
    if (!/\d/.test(pl) || pl.length < 4) return;
    // Ignore pure 4-digit year rows (e.g. an embedded rules table starting with "2026")
    if (/^\d+$/.test(pl)) return;

    const y = parseNum(r[yearCol]);
    const nVal = parseNum(r[normCol]);
    const rawDept = r[deptCol] != null ? String(r[deptCol]).trim().toUpperCase() : '';
    const d = rawDept ? normalizeDeptName(rawDept) || rawDept : '';

    const altConsum = altCol >= 0 ? parseOptionalBoolCell(r[altCol]) : undefined;
    const vanduta = soldCol >= 0 ? parseOptionalBoolCell(r[soldCol]) : undefined;
    const exclusDinCalcul = exclCol >= 0 ? parseOptionalBoolCell(r[exclCol]) : undefined;

    if (
      y == null &&
      nVal == null &&
      !d &&
      altConsum === undefined &&
      vanduta === undefined &&
      exclusDinCalcul === undefined
    ) {
      return;
    }

    const entry: FleetTruckMeta = { y, n: nVal, d };
    if (altConsum !== undefined) entry.altConsum = altConsum;
    if (vanduta !== undefined) entry.vanduta = vanduta;
    if (exclusDinCalcul !== undefined) entry.exclusDinCalcul = exclusDinCalcul;
    parsed[pl] = entry;
  });

  return parsed;
}

function parseExplicitNormRulesFromRows(rows: unknown[][]): {
  years: number[];
  rules: Record<string, number>;
} {
  const rules: Record<string, number> = {};
  const yearSet = new Set<number>();
  if (!rows || rows.length === 0) return { years: [], rules };

  const normalizeRuleDeptHeader = (raw: unknown): string | null => {
    const clean = normalizeHeaderForCamioane(raw)
      .replace(/\(L\s*100\)/g, '')
      .replace(/L\s*100/g, '')
      .trim();
    if (!clean) return null;
    if (clean === 'ALT CONSUM' || clean === 'ALT' || clean === 'COMUNITATE') {
      return 'ALT_CONSUM';
    }
    if (
      clean === 'AN' ||
      clean === 'AN FABRICATIE' ||
      clean === 'CAMIOANE ACTIVE' ||
      clean === 'NR INMATRICULARE' ||
      clean === 'CAMION' ||
      clean === 'CONSUM NORMAT' ||
      clean === 'NORMAT' ||
      clean === 'DEPARTAMENT' ||
      clean === 'DEPT'
    ) {
      return null;
    }
    if (clean.length <= 20) {
      const normalized = normalizeDeptName(clean);
      if (!normalized || isNonOperationalDept(normalized)) return null;
      return normalized;
    }
    return null;
  };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    const hdrs = r.map(normalizeHeaderForCamioane);

    // Format A: Matrix header (AN FABRICATIE | EXTERN | INTERN | ALT CONSUM | ...)
    const yearCol = hdrs.findIndex((h) => h === 'AN' || h === 'AN FABRICATIE');
    if (yearCol >= 0) {
      const deptCols: Array<{ col: number; dept: string }> = [];
      for (let c = 0; c < r.length; c++) {
        if (c === yearCol) continue;
        const dKey = normalizeRuleDeptHeader(r[c]);
        if (dKey) deptCols.push({ col: c, dept: dKey });
      }
      if (
        deptCols.length >= 2 &&
        deptCols.some((d) => d.dept === 'EXTERN' || d.dept === 'INTERN' || d.dept === 'ALT_CONSUM')
      ) {
        for (let j = i + 1; j < rows.length; j++) {
          const dr = rows[j];
          if (!Array.isArray(dr)) break;
          const yVal = parseNum(dr[yearCol]);
          if (yVal == null || yVal < 1990 || yVal > 2100) {
            if (dr.every((cell) => cell == null || String(cell).trim() === '')) continue;
            break;
          }
          const yInt = Math.round(yVal);
          yearSet.add(yInt);
          for (const dc of deptCols) {
            const val = parseNum(dr[dc.col]);
            if (val != null && val > 0 && val < 100) {
              rules[`${yInt}|${dc.dept}`] = Math.round(val * 100) / 100;
            }
          }
        }
        continue;
      }

      // Format B: 3-column table without plate column (AN | DEPARTAMENT | CONSUM NORMAT)
      const hasPlateCol = hdrs.some(
        (h) => h.includes('INMATRICULARE') || h === 'CAMION' || h === 'VEHICUL'
      );
      const deptCol = hdrs.findIndex((h) => h.includes('DEPARTAMENT') || h === 'DEPT');
      const normCol = hdrs.findIndex((h) => h.includes('NORMAT') || h === 'CONSUM');
      if (!hasPlateCol && deptCol >= 0 && normCol >= 0) {
        for (let j = i + 1; j < rows.length; j++) {
          const dr = rows[j];
          if (!Array.isArray(dr)) break;
          const yVal = parseNum(dr[yearCol]);
          const val = parseNum(dr[normCol]);
          const dKey = normalizeRuleDeptHeader(dr[deptCol]);
          if (yVal == null || yVal < 1990 || yVal > 2100 || !dKey) continue;
          const yInt = Math.round(yVal);
          yearSet.add(yInt);
          if (val != null && val > 0 && val < 100) {
            rules[`${yInt}|${dKey}`] = Math.round(val * 100) / 100;
          }
        }
      }
    }
  }

  return {
    years: Array.from(yearSet).sort((a, b) => b - a),
    rules,
  };
}

const KNOWN_SOFERI_DEPTS = new Set([
  'EXTERN',
  'INTERN',
  'COMUNITATE',
  'FRIGO',
  'PRELATA',
  'BASCU',
  'BASCULANTA',
  'CISTERNA',
  'LOGISTICA',
  'ATELIER',
  'MECANIC',
  'BIROU',
  'DISPECER',
  'CONTAINER',
]);

const FORBIDDEN_SOFERI_DEPT_TOKENS = new Set([
  'DEPARTAMENT',
  'DEPT',
  'SOFER',
  'SOFERI',
  'NUME',
  'PRENUME',
  'NUME PRENUME',
  'NUME SI PRENUME',
  'NUME SOFER',
  'ANGAJAT',
  'DRIVER',
  'LICHIDAT',
  'LICHIDATI',
  'EXCLUS',
  'EXCLUS DIN CALCUL',
  'EXCLUSI',
  'INCLUS',
  'ACTIV',
  'STATUS',
  'DA',
  'NU',
  'YES',
  'NO',
  'TRUE',
  'FALSE',
  'NR',
  'NR CRT',
  'CRT',
  'TOTAL',
  'TOTAL GENERAL',
  'OBS',
  'OBSERVATII',
  'DATA',
  'TELEFON',
  'CNP',
  'LISTA SOFERI',
  'LISTA SOFERI FLOTA',
]);

function cleanSoferiDeptToken(raw: unknown): string {
  const n = norm(raw);
  if (!n) return '';
  if (FORBIDDEN_SOFERI_DEPT_TOKENS.has(n)) return '';
  if (/^\d+([.,]\d+)?$/.test(n)) return '';
  if (n.length > 28) return '';
  return n;
}

function isSkippableSoferiName(nameNorm: string): boolean {
  if (!nameNorm) return true;
  if (FORBIDDEN_SOFERI_DEPT_TOKENS.has(nameNorm)) return true;
  if (/^\d+$/.test(nameNorm)) return true;
  return false;
}

interface ParsedSoferiEntry {
  dept: string;
  liquidated?: boolean;
  excluded?: boolean;
}

function parseSoferiBoolOrStatusCell(
  raw: unknown,
  kind: 'liquidated' | 'excluded'
): boolean | undefined {
  const basic = parseOptionalBoolCell(raw);
  if (basic !== undefined) return basic;
  const s = cleanDeptTokenForMatch(raw);
  if (!s) return undefined;
  if (kind === 'liquidated') {
    if (s === 'LICHIDAT' || s === 'LICHIDATA' || s === 'LICHIDATI' || s === 'PLECAT' || s === 'INACTIV') {
      return true;
    }
    if (s === 'ACTIV' || s === 'ACTIVA' || s === 'ANGAJAT') return false;
  } else {
    if (
      s === 'EXCLUS' ||
      s === 'EXCLUS DIN CALCUL' ||
      s === 'EXCLUSI' ||
      s === 'EXCLUSA' ||
      s === 'EXCLUSE'
    ) {
      return true;
    }
    if (s === 'INCLUS' || s === 'INCLUS IN CALCUL' || s === 'ACTIV') return false;
  }
  return undefined;
}

function parseSoferiMatrixMeta(rows: unknown[][]): Record<string, ParsedSoferiEntry> {
  const parsed: Record<string, ParsedSoferiEntry> = {};
  if (!rows || rows.length === 0) return parsed;

  let headerRowIdx = -1;
  let fullNameCol = -1;
  let numeCol = -1;
  let prenumeCol = -1;
  let deptCol = -1;
  let liqCol = -1;
  let statusCol = -1;
  let exclCol = -1;

  const scanLimit = Math.min(rows.length, 15);
  for (let i = 0; i < scanLimit; i++) {
    const r = rows[i];
    if (!Array.isArray(r)) continue;
    const norms = r.map((cell) => norm(cell));

    const fCol = norms.findIndex(
      (c) =>
        c === 'NUME PRENUME' ||
        c === 'NUME SI PRENUME' ||
        c === 'NUME SOFER' ||
        c === 'SOFER' ||
        c === 'ANGAJAT' ||
        c === 'DRIVER'
    );
    const nCol = norms.findIndex((c) => c === 'NUME' || c === 'NUME DE FAMILIE');
    const pCol = norms.findIndex((c) => c === 'PRENUME');
    const dCol = norms.findIndex(
      (c) => c === 'DEPARTAMENT' || c === 'DEPT' || c.startsWith('DEPARTAMENT ')
    );

    if (dCol >= 0 || fCol >= 0 || (nCol >= 0 && pCol >= 0)) {
      headerRowIdx = i;
      fullNameCol = fCol >= 0 ? fCol : nCol >= 0 && pCol < 0 ? nCol : -1;
      numeCol = nCol;
      prenumeCol = pCol;
      deptCol = dCol;
      liqCol = norms.findIndex((c) => c === 'LICHIDAT' || c === 'LICHIDATI' || c.includes('LICHIDAT'));
      statusCol = norms.findIndex((c) => c === 'STATUS');
      exclCol = norms.findIndex(
        (c) =>
          c === 'EXCLUS' ||
          c === 'EXCLUS DIN CALCUL' ||
          c === 'EXCLUSI' ||
          c === 'CALCUL' ||
          c.includes('EXCLUS')
      );
      break;
    }
  }

  if (headerRowIdx >= 0) {
    for (const r of rows.slice(headerRowIdx + 1)) {
      if (!Array.isArray(r)) continue;
      let rawName = '';
      if (fullNameCol >= 0) {
        rawName = String(r[fullNameCol] ?? '').trim();
      } else if (numeCol >= 0 || prenumeCol >= 0) {
        const p1 = numeCol >= 0 ? String(r[numeCol] ?? '').trim() : '';
        const p2 = prenumeCol >= 0 ? String(r[prenumeCol] ?? '').trim() : '';
        rawName = `${p1} ${p2}`.trim();
      } else if (r[0] != null) {
        rawName = String(r[0]).trim();
      }

      const nKey = norm(rawName);
      if (isSkippableSoferiName(nKey)) continue;

      const depRaw = deptCol >= 0 ? norm(r[deptCol]) : '';
      const depUpper =
        depRaw && isAutoExclusionDept(depRaw)
          ? depRaw
          : deptCol >= 0
            ? cleanSoferiDeptToken(r[deptCol]) || 'EXTERN'
            : 'EXTERN';

      const liqFromCol = liqCol >= 0 ? parseSoferiBoolOrStatusCell(r[liqCol], 'liquidated') : undefined;
      const liqFromStatus =
        liqFromCol === undefined && statusCol >= 0
          ? parseSoferiBoolOrStatusCell(r[statusCol], 'liquidated')
          : undefined;
      const liquidated = liqFromCol !== undefined ? liqFromCol : liqFromStatus;

      const exclFromCol = exclCol >= 0 ? parseSoferiBoolOrStatusCell(r[exclCol], 'excluded') : undefined;
      const exclFromStatus =
        exclFromCol === undefined && statusCol >= 0
          ? parseSoferiBoolOrStatusCell(r[statusCol], 'excluded')
          : undefined;
      const excluded =
        isAutoExclusionDept(depUpper) ||
        (exclFromCol !== undefined ? exclFromCol : exclFromStatus) === true
          ? true
          : exclFromCol !== undefined
            ? exclFromCol
            : exclFromStatus;

      const entry: ParsedSoferiEntry = { dept: depUpper };
      if (liquidated !== undefined) entry.liquidated = liquidated;
      if (excluded !== undefined) entry.excluded = excluded;
      parsed[nKey] = entry;
    }
    return parsed;
  }

  // Fallback for headerless sheets: inspect column cardinalities before assigning departments
  const candidateRows = rows.filter((r) => {
    if (!Array.isArray(r) || r.length === 0) return false;
    const c0 = norm(r[0]);
    return Boolean(c0) && !isSkippableSoferiName(c0);
  });

  if (candidateRows.length === 0) return parsed;

  const analyzeCol = (colIdx: number) => {
    const unique = new Set<string>();
    let nonEmpty = 0;
    let knownDeptHits = 0;
    for (const r of candidateRows) {
      const tok = cleanSoferiDeptToken(r[colIdx]);
      if (!tok) continue;
      nonEmpty++;
      unique.add(tok);
      if (KNOWN_SOFERI_DEPTS.has(tok)) knownDeptHits++;
    }
    return { uniqueCount: unique.size, nonEmpty, knownDeptHits };
  };

  const c1 = analyzeCol(1);
  const c2 = analyzeCol(2);
  const col0HasSpacesCount = candidateRows.filter((r) =>
    norm(r[0]).includes(' ')
  ).length;
  const col0MostlyFullNames = col0HasSpacesCount >= candidateRows.length * 0.6;

  const col2LooksLikeDept =
    c2.nonEmpty > 0 &&
    (c2.knownDeptHits > 0 ||
      (c2.uniqueCount <= 5 && candidateRows.length >= 6 && col0MostlyFullNames === false));

  const col1LooksLikeDept =
    !col2LooksLikeDept &&
    c1.nonEmpty > 0 &&
    (c1.knownDeptHits > 0 ||
      (col0MostlyFullNames && c1.uniqueCount <= Math.max(4, Math.floor(candidateRows.length / 2))));

  for (const r of candidateRows) {
    let rawName = '';
    let depUpper = 'EXTERN';

    if (col2LooksLikeDept) {
      rawName = `${r[0] ?? ''} ${r[1] ?? ''}`.trim();
      depUpper = cleanSoferiDeptToken(r[2]) || 'EXTERN';
    } else if (col1LooksLikeDept) {
      rawName = String(r[0] ?? '').trim();
      depUpper = cleanSoferiDeptToken(r[1]) || 'EXTERN';
    } else {
      // [Nume, Prenume] or single column [Nume Prenume] — combine columns without treating Prenume as a department
      const p0 = String(r[0] ?? '').trim();
      const p1 = r[1] != null ? String(r[1]).trim() : '';
      const p1Norm = norm(p1);
      const p1LooksLikeName =
        Boolean(p1Norm) &&
        !FORBIDDEN_SOFERI_DEPT_TOKENS.has(p1Norm) &&
        !/^\d+([.,]\d+)?$/.test(p1Norm);
      rawName = !col0MostlyFullNames && p1LooksLikeName ? `${p0} ${p1}`.trim() : p0;
      depUpper = 'EXTERN';
    }

    const nKey = norm(rawName);
    if (isSkippableSoferiName(nKey)) continue;
    const entry: ParsedSoferiEntry = { dept: depUpper };
    if (isAutoExclusionDept(depUpper)) entry.excluded = true;
    parsed[nKey] = entry;
  }

  return parsed;
}

function parseSoferiMatrix(rows: unknown[][]): DriverDeptMap {
  const meta = parseSoferiMatrixMeta(rows);
  const out: DriverDeptMap = {};
  for (const [k, v] of Object.entries(meta)) {
    out[k] = v.dept;
  }
  return out;
}

function diffCamioane(parsed: FleetTruckMap, existing: FleetTruckMap) {
  const items: TruckDiffItem[] = [];
  let unchangedCount = 0;

  for (const [key, inc] of Object.entries(parsed)) {
    const ex = existing[key];
    if (!ex) {
      items.push({ key, kind: 'new', incoming: inc });
    } else {
      const sameY = (ex.y ?? null) === (inc.y ?? null);
      const sameN = (ex.n ?? null) === (inc.n ?? null);
      const sameD = (ex.d || '') === (inc.d || '');
      const sameAlt =
        inc.altConsum === undefined || Boolean(ex.altConsum) === Boolean(inc.altConsum);
      const sameSold =
        inc.vanduta === undefined || Boolean(ex.vanduta) === Boolean(inc.vanduta);
      const sameExcl =
        inc.exclusDinCalcul === undefined ||
        Boolean(ex.exclusDinCalcul) === Boolean(inc.exclusDinCalcul);

      if (sameY && sameN && sameD && sameAlt && sameSold && sameExcl) {
        unchangedCount++;
      } else {
        items.push({
          key,
          kind: 'modified',
          incoming: {
            ...inc,
            altConsum: inc.altConsum !== undefined ? inc.altConsum : ex.altConsum,
            vanduta: inc.vanduta !== undefined ? inc.vanduta : ex.vanduta,
            exclusDinCalcul:
              inc.exclusDinCalcul !== undefined ? inc.exclusDinCalcul : ex.exclusDinCalcul,
          },
          existing: ex,
        });
      }
    }
  }

  items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'new' ? -1 : 1;
    return a.key.localeCompare(b.key);
  });

  return { items, unchangedCount };
}

function diffSoferi(
  parsed: Record<string, ParsedSoferiEntry>,
  existing: DriverDeptMap,
  existingLiq: LiquidatedDriverMap = {},
  existingExcl: ExcludedDriverMap = {}
) {
  const items: DriverDiffItem[] = [];
  let unchangedCount = 0;

  for (const [key, inc] of Object.entries(parsed)) {
    const exDept = existing[key];
    const exLiq = Boolean(existingLiq[key]);
    const exExcl = Boolean(existingExcl[key]);
    if (exDept == null) {
      items.push({
        key,
        kind: 'new',
        incomingDept: inc.dept,
        incomingLiquidated: inc.liquidated,
        incomingExcluded: inc.excluded,
      });
    } else {
      const sameDept = (exDept || '') === inc.dept;
      const sameLiq = inc.liquidated === undefined || exLiq === Boolean(inc.liquidated);
      const sameExcl = inc.excluded === undefined || exExcl === Boolean(inc.excluded);
      if (sameDept && sameLiq && sameExcl) {
        unchangedCount++;
      } else {
        items.push({
          key,
          kind: 'modified',
          incomingDept: inc.dept,
          existingDept: exDept,
          incomingLiquidated: inc.liquidated !== undefined ? inc.liquidated : exLiq,
          existingLiquidated: exLiq,
          incomingExcluded: inc.excluded !== undefined ? inc.excluded : exExcl,
          existingExcluded: exExcl,
        });
      }
    }
  }

  items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'new' ? -1 : 1;
    return a.key.localeCompare(b.key);
  });

  return { items, unchangedCount };
}

export async function inspectWorkbookImport(
  file: File,
  currentState: AppStorageState,
  target: PendingImportTarget
): Promise<{
  detected: DetectedWorkbookSheets;
  diffPreview: ImportDiffPreview;
  defaultSelectedTruckDiffs: string[];
  defaultSelectedDriverDiffs: string[];
  defaultSelectedDriverDiffsToLiquidate: string[];
  defaultSelectedDriverDiffsToExclude: string[];
  detectedMonthKey?: string;
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });

  const toRows = (sheetName: string): unknown[][] =>
    XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: null,
      raw: true,
    });

  const matched: DetectedWorkbookSheets['matched'] = {};

  for (const name of wb.SheetNames) {
    const nName = norm(name);
    if (
      !matched.gits &&
      (nName === 'GITS' || nName.includes('GITS') || nName.includes('FOI PARCURS'))
    ) {
      matched.gits = name;
    } else if (
      !matched.volvo &&
      (nName === 'IMPORT VOLVO' ||
        nName === 'VOLVO' ||
        nName.includes('VOLVO') ||
        nName.includes('TELEMATICA') ||
        findHeaderRow(toRows(name), 'VEHICUL') >= 0)
    ) {
      matched.volvo = name;
    } else if (!matched.camioane && (nName === 'CAMIOANE' || nName === 'MASINI')) {
      matched.camioane = name;
    } else if (!matched.soferi && nName === 'SOFERI') {
      matched.soferi = name;
    }
  }

  if (!matched.gits) {
    for (const name of wb.SheetNames) {
      if (
        name === matched.volvo ||
        name === matched.camioane ||
        name === matched.soferi
      ) {
        continue;
      }
      if (findHeaderRow(toRows(name), 'INMATRICULARE') >= 0) {
        matched.gits = name;
        break;
      }
    }
  }

  if (target === 'volvo' && !matched.volvo && wb.SheetNames[0]) {
    matched.volvo = wb.SheetNames[0];
  }

  const detectedMonthKey =
    parseMonthKeyFromString(file.name) ||
    (matched.volvo ? parseMonthKeyFromString(matched.volvo) : null) ||
    wb.SheetNames.map(parseMonthKeyFromString).find((x) => Boolean(x)) ||
    undefined;

  const detected: DetectedWorkbookSheets = {
    allSheetNames: wb.SheetNames,
    matched,
  };

  const diffPreview: ImportDiffPreview = {};
  const camSheet =
    matched.camioane || (target === 'camioane' ? wb.SheetNames[0] : undefined);
  if (camSheet && wb.Sheets[camSheet]) {
    const parsedTrucks = parseCamioaneMatrix(toRows(camSheet));
    if (Object.keys(parsedTrucks).length > 0) {
      diffPreview.camioane = diffCamioane(parsedTrucks, currentState.fleet);
    }
  }

  const sofSheet =
    matched.soferi || (target === 'soferi' ? wb.SheetNames[0] : undefined);
  if (sofSheet && wb.Sheets[sofSheet]) {
    const parsedDrivers = parseSoferiMatrixMeta(toRows(sofSheet));
    if (Object.keys(parsedDrivers).length > 0) {
      diffPreview.soferi = diffSoferi(
        parsedDrivers,
        currentState.dept,
        currentState.liquidatedDrivers,
        currentState.excludedDrivers
      );
    }
  }

  const incomingPlates = new Set<string>();
  const incomingDrivers = new Set<string>();

  for (const name of wb.SheetNames) {
    const nName = norm(name);
    const rows = toRows(name);
    if (nName === 'GITS' || findHeaderRow(rows, 'INMATRICULARE') >= 0) {
      const gitsArr = parseGitsMatrix(rows);
      for (const g of gitsArr) {
        if (g.a) incomingPlates.add(plate(g.a));
        if (g.b) incomingDrivers.add(norm(g.b));
        if (g.c) incomingDrivers.add(norm(g.c));
      }
    }
    if (
      nName !== 'GITS' &&
      !nName.includes('GITS') &&
      nName !== 'CAMIOANE' &&
      nName !== 'MASINI' &&
      nName !== 'SOFERI' &&
      nName !== 'NORME' &&
      nName !== 'NORME AUTOMATE' &&
      (nName === 'IMPORT VOLVO' || nName === 'VOLVO' || findHeaderRow(rows, 'VEHICUL') >= 0)
    ) {
      const hIdx = findHeaderRow(rows, 'VEHICUL');
      const H = (rows[hIdx >= 0 ? hIdx : 0] || []).map(norm);
      const c = H.findIndex((x) => x.includes('VEHICUL'));
      if (c >= 0) {
        for (const r of rows.slice((hIdx >= 0 ? hIdx : 0) + 1)) {
          if (r && r[c] && !isVolvoSummaryOrHeaderRow(r[c - 1], r[c])) {
            incomingPlates.add(plate(r[c]));
            if (r[c - 1]) incomingDrivers.add(norm(swap(String(r[c - 1]))));
          }
        }
      }
    }
    if (nName === 'CAMIOANE' || nName === 'MASINI') {
      const parsedTrucks = parseCamioaneMatrix(rows);
      for (const pl of Object.keys(parsedTrucks)) incomingPlates.add(pl);
    }
    if (nName === 'SOFERI') {
      const parsedDrivers = parseSoferiMatrix(rows);
      for (const dr of Object.keys(parsedDrivers)) incomingDrivers.add(dr);
    }
  }

  const absentTrucks = Object.keys(currentState.fleet)
    .filter((pl) => !currentState.fleet[pl]?.vanduta && !incomingPlates.has(pl))
    .sort();

  const absentDrivers = Object.keys(currentState.dept)
    .filter(
      (dr) =>
        !currentState.liquidatedDrivers?.[dr] &&
        !currentState.excludedDrivers?.[dr] &&
        !incomingDrivers.has(dr)
    )
    .sort();

  if (absentTrucks.length > 0) diffPreview.absentTrucks = absentTrucks;
  if (absentDrivers.length > 0) diffPreview.absentDrivers = absentDrivers;

  const soferiItems = diffPreview.soferi?.items ?? [];

  return {
    detected,
    diffPreview,
    defaultSelectedTruckDiffs: diffPreview.camioane
      ? diffPreview.camioane.items.map((i) => i.key)
      : [],
    defaultSelectedDriverDiffs: soferiItems.map((i) => i.key),
    defaultSelectedDriverDiffsToLiquidate: soferiItems
      .filter((i) => Boolean(i.incomingLiquidated ?? i.existingLiquidated))
      .map((i) => i.key),
    defaultSelectedDriverDiffsToExclude: soferiItems
      .filter(
        (i) =>
          Boolean(i.incomingExcluded ?? i.existingExcluded) ||
          isAutoExclusionDept(i.incomingDept)
      )
      .map((i) => i.key),
    detectedMonthKey,
  };
}

function importCamioaneFromRows(
  rows: unknown[][],
  sheetName: string,
  mode: 'add' | 'rep',
  existing: FleetTruckMap,
  selectedDiffKeys?: Set<string>
): { fleet: FleetTruckMap; message: string; error?: string } {
  const parsed = parseCamioaneMatrix(rows);
  const count = Object.keys(parsed).length;
  if (!count) {
    return {
      fleet: existing,
      message: '',
      error: `Foaia ${sheetName}: nu am găsit camioane (nr. înmatriculare, an fabricație, consum normat, departament).`,
    };
  }

  if (mode === 'rep') {
    const next: FleetTruckMap = {};
    for (const [pl, inc] of Object.entries(parsed)) {
      const prevMeta = existing[pl];
      const nextAlt = inc.altConsum !== undefined ? inc.altConsum : prevMeta?.altConsum;
      const nextSold = inc.vanduta !== undefined ? inc.vanduta : prevMeta?.vanduta;
      const nextExcl =
        isAutoExclusionDept(inc.d) ||
        (inc.exclusDinCalcul !== undefined
          ? Boolean(inc.exclusDinCalcul)
          : Boolean(prevMeta?.exclusDinCalcul));
      next[pl] = {
        ...inc,
        altConsum: nextAlt || undefined,
        vanduta: nextSold || undefined,
        exclusDinCalcul: nextExcl || undefined,
      };
    }
    return {
      fleet: next,
      message: `CAMIOANE (${sheetName}): înlocuit cu ${count} camioane.`,
    };
  }

  const { items, unchangedCount } = diffCamioane(parsed, existing);
  const next = { ...existing };
  let appliedNew = 0;
  let appliedMod = 0;

  for (const item of items) {
    if (selectedDiffKeys && !selectedDiffKeys.has(item.key)) continue;
    const prevMeta = existing[item.key];
    const autoExcl = isAutoExclusionDept(item.incoming.d);
    const keepExcl =
      autoExcl ||
      (item.incoming.exclusDinCalcul !== undefined
        ? Boolean(item.incoming.exclusDinCalcul)
        : prevMeta?.exclusDinCalcul && isAutoExclusionDept(prevMeta?.d)
          ? false
          : Boolean(prevMeta?.exclusDinCalcul));
    const keepAlt =
      item.incoming.altConsum !== undefined
        ? item.incoming.altConsum
        : prevMeta?.altConsum;
    const keepSold =
      item.incoming.vanduta !== undefined
        ? item.incoming.vanduta
        : prevMeta?.vanduta;
    next[item.key] = {
      ...item.incoming,
      altConsum: keepAlt || undefined,
      vanduta: keepSold || undefined,
      exclusDinCalcul: keepExcl || undefined,
    };
    if (item.kind === 'new') appliedNew++;
    else appliedMod++;
  }

  const ignoredCount = unchangedCount + (items.length - appliedNew - appliedMod);
  return {
    fleet: next,
    message: `CAMIOANE (${sheetName}): ${appliedNew} noi, ${appliedMod} modificate (${ignoredCount} neschimbate/nebifate păstrate).`,
  };
}

function importSoferiFromRows(
  rows: unknown[][],
  sheetName: string,
  mode: 'add' | 'rep',
  existing: DriverDeptMap,
  existingLiq: LiquidatedDriverMap = {},
  existingExcl: ExcludedDriverMap = {},
  selectedDiffKeys?: Set<string>,
  selectedDiffsToLiquidate?: Set<string>,
  selectedDiffsToExclude?: Set<string>
): {
  dept: DriverDeptMap;
  liquidatedDrivers: LiquidatedDriverMap;
  excludedDrivers: ExcludedDriverMap;
  message: string;
  error?: string;
} {
  const parsedMeta = parseSoferiMatrixMeta(rows);
  const count = Object.keys(parsedMeta).length;
  if (!count) {
    return {
      dept: existing,
      liquidatedDrivers: existingLiq,
      excludedDrivers: existingExcl,
      message: '',
      error: `Foaia ${sheetName}: nu am găsit șoferi (nume prenume, departament).`,
    };
  }

  const { items, unchangedCount } = diffSoferi(parsedMeta, existing, existingLiq, existingExcl);
  const diffKeySet = new Set(items.map((i) => i.key));

  if (mode === 'rep') {
    const nextDept: DriverDeptMap = {};
    const nextLiq: LiquidatedDriverMap = {};
    const nextExcl: ExcludedDriverMap = {};
    for (const [k, meta] of Object.entries(parsedMeta)) {
      nextDept[k] = meta.dept;
      const inDiff = diffKeySet.has(k);
      const shouldLiq =
        inDiff && selectedDiffsToLiquidate
          ? selectedDiffsToLiquidate.has(k)
          : meta.liquidated !== undefined
            ? meta.liquidated
            : Boolean(existingLiq[k]);
      const shouldExcl =
        isAutoExclusionDept(meta.dept) ||
        (inDiff && selectedDiffsToExclude
          ? selectedDiffsToExclude.has(k)
          : meta.excluded !== undefined
            ? meta.excluded
            : Boolean(existingExcl[k]));
      if (shouldLiq) nextLiq[k] = true;
      if (shouldExcl) nextExcl[k] = true;
    }
    return {
      dept: nextDept,
      liquidatedDrivers: nextLiq,
      excludedDrivers: nextExcl,
      message: `SOFERI (${sheetName}): înlocuit cu ${count} șoferi.`,
    };
  }

  const next = { ...existing };
  const nextLiq = { ...existingLiq };
  const nextExcl = { ...existingExcl };
  let appliedNew = 0;
  let appliedMod = 0;

  for (const item of items) {
    if (selectedDiffKeys && !selectedDiffKeys.has(item.key)) continue;
    next[item.key] = item.incomingDept;

    const shouldLiq = selectedDiffsToLiquidate
      ? selectedDiffsToLiquidate.has(item.key)
      : item.incomingLiquidated !== undefined
        ? Boolean(item.incomingLiquidated)
        : Boolean(existingLiq[item.key]);
    if (shouldLiq) nextLiq[item.key] = true;
    else delete nextLiq[item.key];

    const autoExcl = isAutoExclusionDept(item.incomingDept);
    const shouldExcl =
      autoExcl ||
      (selectedDiffsToExclude
        ? selectedDiffsToExclude.has(item.key)
        : item.incomingExcluded !== undefined
          ? Boolean(item.incomingExcluded)
          : existingExcl[item.key] && isAutoExclusionDept(existing[item.key])
            ? false
            : Boolean(existingExcl[item.key]));
    if (shouldExcl) nextExcl[item.key] = true;
    else delete nextExcl[item.key];

    if (item.kind === 'new') appliedNew++;
    else appliedMod++;
  }

  const ignoredCount = unchangedCount + (items.length - appliedNew - appliedMod);
  return {
    dept: next,
    liquidatedDrivers: nextLiq,
    excludedDrivers: nextExcl,
    message: `SOFERI (${sheetName}): ${appliedNew} noi, ${appliedMod} modificați (${ignoredCount} neschimbați/nebifați păstrați).`,
  };
}

export async function importWorkbookMulti(
  file: File,
  selectedTargets: ('gits' | 'volvo' | 'camioane' | 'soferi')[],
  mode: 'add' | 'rep',
  currentState: AppStorageState,
  allowSingleSheetFallback: boolean,
  selection?: {
    selectedTruckDiffs?: Set<string>;
    selectedDriverDiffs?: Set<string>;
    selectedDriverDiffsToLiquidate?: Set<string>;
    selectedDriverDiffsToExclude?: Set<string>;
    selectedAbsentTrucksToSell?: Set<string>;
    selectedAbsentDriversToLiquidate?: Set<string>;
    selectedAbsentDriversToExclude?: Set<string>;
  },
  overrideMonthKey?: string
): Promise<{
  nextState: AppStorageState;
  messages: Partial<Record<'g' | 'v' | 'c' | 's', string>>;
  errors: string[];
  summaryToast: string;
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });

  const findSheet = (aliases: string[]): string | null => {
    const upperAliases = aliases.map((a) => norm(a));
    const found = wb.SheetNames.find((name) => upperAliases.includes(norm(name)));
    if (found) return found;
    if (allowSingleSheetFallback && selectedTargets.length === 1 && wb.SheetNames[0]) {
      return wb.SheetNames[0];
    }
    return null;
  };

  const toRows = (sheetName: string): unknown[][] =>
    XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: null,
      raw: true,
    });

  let workingState: AppStorageState = {
    gits: [...currentState.gits],
    volvo: [...currentState.volvo],
    fleet: { ...currentState.fleet },
    dept: { ...currentState.dept },
    deptHistory: { ...(currentState.deptHistory || {}) },
    liquidatedDrivers: { ...(currentState.liquidatedDrivers || {}) },
    excludedDrivers: { ...(currentState.excludedDrivers || {}) },
    normRules: currentState.normRules || DEFAULT_NORM_RULES,
    customDepartments: [...(currentState.customDepartments || [])],
  };
  const messages: Partial<Record<'g' | 'v' | 'c' | 's', string>> = {};
  const errors: string[] = [];
  const okSummaries: string[] = [];

  if (selection?.selectedAbsentTrucksToSell) {
    for (const pl of selection.selectedAbsentTrucksToSell) {
      const curr = workingState.fleet[pl] || {};
      workingState.fleet[pl] = { ...curr, vanduta: true };
    }
  }
  if (selection?.selectedAbsentDriversToLiquidate) {
    for (const dr of selection.selectedAbsentDriversToLiquidate) {
      workingState.liquidatedDrivers = {
        ...(workingState.liquidatedDrivers || {}),
        [dr]: true,
      };
    }
  }
  if (selection?.selectedAbsentDriversToExclude) {
    for (const dr of selection.selectedAbsentDriversToExclude) {
      workingState.excludedDrivers = {
        ...(workingState.excludedDrivers || {}),
        [dr]: true,
      };
    }
  }

  // Process master tables first so Volvo import sees updated trucks/drivers
  if (selectedTargets.includes('camioane')) {
    const sn = findSheet(['CAMIOANE', 'MASINI']);
    if (!sn) {
      errors.push('Nu am găsit foaia CAMIOANE / MASINI în fișier.');
    } else {
      const camRows = toRows(sn);
      const res = importCamioaneFromRows(
        camRows,
        sn,
        mode,
        workingState.fleet,
        selection?.selectedTruckDiffs
      );
      if (res.error) errors.push(res.error);
      else {
        let importedFleet = res.fleet;
        const derivedRes = deriveNormRulesFromFleet(
          importedFleet,
          workingState.normRules || DEFAULT_NORM_RULES,
          mode === 'rep' ? 'overwrite_from_fleet' : 'missing_only'
        );

        // Also parse any explicit norms table inside CAMIOANE sheet or a dedicated NORME sheet
        const explicitCamRules = parseExplicitNormRulesFromRows(camRows);
        const normSheetName = wb.SheetNames.find((name) => {
          const nn = norm(name);
          return nn === 'NORME' || nn === 'NORME AUTOMATE';
        });
        const explicitExtraRules = normSheetName
          ? parseExplicitNormRulesFromRows(toRows(normSheetName))
          : { years: [], rules: {} };

        const mergedYears = Array.from(
          new Set([
            ...derivedRes.normRules.years,
            ...explicitCamRules.years,
            ...explicitExtraRules.years,
          ])
        ).sort((a, b) => b - a);
        const mergedRulesMap = {
          ...derivedRes.normRules.rules,
          ...explicitCamRules.rules,
          ...explicitExtraRules.rules,
        };
        const nextNormRules: NormRulesConfig = {
          years: mergedYears,
          rules: mergedRulesMap,
          autoApply: derivedRes.normRules.autoApply,
        };

        if (nextNormRules.autoApply) {
          importedFleet = applyNormRulesToFleet(
            importedFleet,
            nextNormRules,
            'missing_only'
          ).fleet;
        }

        const nextCustomDepts = syncCustomDepartmentsFromFleet(
          importedFleet,
          workingState.customDepartments || []
        );

        workingState = {
          ...workingState,
          fleet: importedFleet,
          normRules: nextNormRules,
          customDepartments: nextCustomDepts,
        };
        const extraRuleMsg =
          derivedRes.updatedRulesCount > 0 ||
          Object.keys(explicitCamRules.rules).length > 0 ||
          Object.keys(explicitExtraRules.rules).length > 0
            ? ` Norme automate actualizate din ${sn}.`
            : '';
        const finalMsg = `${res.message}${extraRuleMsg}`;
        messages.c = finalMsg;
        okSummaries.push(finalMsg);
      }
    }
  }

  if (selectedTargets.includes('soferi')) {
    const sn = findSheet(['SOFERI']);
    if (!sn) {
      errors.push('Nu am găsit foaia SOFERI în fișier.');
    } else {
      const res = importSoferiFromRows(
        toRows(sn),
        sn,
        mode,
        workingState.dept,
        workingState.liquidatedDrivers || {},
        workingState.excludedDrivers || {},
        selection?.selectedDriverDiffs,
        selection?.selectedDriverDiffsToLiquidate,
        selection?.selectedDriverDiffsToExclude
      );
      if (res.error) errors.push(res.error);
      else {
        workingState = {
          ...workingState,
          dept: res.dept,
          liquidatedDrivers: res.liquidatedDrivers,
          excludedDrivers: res.excludedDrivers,
        };
        messages.s = res.message;
        okSummaries.push(res.message);
      }
    }
  }

  if (selectedTargets.includes('gits')) {
    let sn =
      findSheet(['FOI PARCURS', 'FOI DE PARCURS', 'GITS']) ||
      wb.SheetNames.find((name) => norm(name).includes('GITS') || norm(name).includes('FOI PARCURS')) ||
      wb.SheetNames.find((name) => findHeaderRow(toRows(name), 'INMATRICULARE') >= 0) ||
      null;
    if (!sn && wb.SheetNames.length === 1 && wb.SheetNames[0]) {
      sn = wb.SheetNames[0];
    }
    if (!sn) {
      errors.push('Nu am găsit foaia Foi Parcurs / GITS în fișier.');
    } else {
      const res = importGitsFromRows(toRows(sn), sn, mode, workingState.gits);
      if (res.error) errors.push(res.error);
      else {
        workingState = { ...workingState, gits: res.gits };
        messages.g = res.message;
        okSummaries.push(res.message);
      }
    }
  }

  if (selectedTargets.includes('volvo')) {
    const volvoSheets: string[] = [];
    for (const name of wb.SheetNames) {
      const nName = norm(name);
      if (
        nName === 'GITS' ||
        nName.includes('GITS') ||
        nName === 'CAMIOANE' ||
        nName === 'MASINI' ||
        nName === 'SOFERI' ||
        nName === 'NORME' ||
        nName === 'NORME AUTOMATE'
      ) {
        continue;
      }
      const rows = toRows(name);
      if (findHeaderRow(rows, 'INMATRICULARE') >= 0 && findHeaderRow(rows, 'VEHICUL') < 0) {
        continue;
      }
      if (findHeaderRow(rows, 'VEHICUL') >= 0) {
        volvoSheets.push(name);
      }
    }
    if (volvoSheets.length === 0) {
      const found = findSheet(['TELEMATICA', 'TELEMATICĂ', 'IMPORT VOLVO', 'VOLVO']);
      if (found) volvoSheets.push(found);
      else if (wb.SheetNames.length === 1) volvoSheets.push(wb.SheetNames[0]);
    }

    if (volvoSheets.length === 0) {
      errors.push('Nu am găsit nicio foaie Telematică / Volvo validă în fișier.');
    } else {
      let sheetWorkingState = { ...workingState };
      if (mode === 'rep') {
        sheetWorkingState.volvo = [];
      }
      const sheetMsgs: string[] = [];
      for (let idx = 0; idx < volvoSheets.length; idx++) {
        const sn = volvoSheets[idx];
        const rows = toRows(sn);
        const sheetMode = idx === 0 ? mode : 'add';
        const res = importVolvoFromRows(rows, sn, sheetMode, sheetWorkingState, overrideMonthKey);
        if (res.error) {
          if (idx === 0) errors.push(res.error);
        } else {
          sheetWorkingState = {
            ...sheetWorkingState,
            volvo: res.volvo,
            fleet: res.fleet,
            dept: res.dept,
          };
          sheetMsgs.push(res.message);
        }
      }
      workingState = sheetWorkingState;
      const finalMsg = `VOLVO (${volvoSheets.join(', ')}): ${sheetMsgs.join(' · ')}`;
      messages.v = finalMsg;
      okSummaries.push(finalMsg);
    }
  }

  return {
    nextState: workingState,
    messages,
    errors,
    summaryToast: okSummaries.join(' · ') || errors[0] || 'Import finalizat.',
  };
}

export async function importGitsWorkbook(
  file: File,
  mode: 'add' | 'rep',
  existing: GitsRecord[]
): Promise<{ gits: GitsRecord[]; message: string; error?: string }> {
  const { rows, sheetName } = await readWorkbookSheet(file, ['GITS']);
  return importGitsFromRows(rows, sheetName, mode, existing);
}

export async function importVolvoWorkbook(
  file: File,
  mode: 'add' | 'rep',
  currentState: AppStorageState,
  overrideMonthKey?: string
): Promise<{
  volvo: VolvoRawRow[];
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  message: string;
  error?: string;
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const volvoSheets: string[] = [];
  for (const name of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], {
      header: 1,
      defval: null,
      raw: true,
    });
    if (findHeaderRow(rows, 'VEHICUL') >= 0) {
      volvoSheets.push(name);
    }
  }
  if (volvoSheets.length === 0) {
    const upperTargets = ['IMPORT VOLVO', 'VOLVO'].map((p) => p.trim().toUpperCase());
    const found =
      wb.SheetNames.find((x) => upperTargets.includes(x.trim().toUpperCase())) ||
      wb.SheetNames.find((x) => {
        const nn = norm(x);
        return nn.includes('VOLVO') || nn.includes('IMPORT');
      }) ||
      wb.SheetNames[0];
    if (found) volvoSheets.push(found);
  }

  if (volvoSheets.length === 0) {
    return {
      volvo: currentState.volvo,
      fleet: currentState.fleet,
      dept: currentState.dept,
      message: '',
      error: 'Nu am găsit nicio foaie Volvo validă cu coloana „Vehicule” în fișier.',
    };
  }

  let workingState: AppStorageState = {
    ...currentState,
    volvo: mode === 'rep' ? [] : [...currentState.volvo],
  };

  const sheetMsgs: string[] = [];
  for (let idx = 0; idx < volvoSheets.length; idx++) {
    const sn = volvoSheets[idx];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], {
      header: 1,
      defval: null,
      raw: true,
    });
    const sheetMode = idx === 0 ? mode : 'add';
    const res = importVolvoFromRows(rows, sn, sheetMode, workingState, overrideMonthKey);
    if (!res.error) {
      workingState = {
        ...workingState,
        volvo: res.volvo,
        fleet: res.fleet,
        dept: res.dept,
      };
      sheetMsgs.push(res.message);
    }
  }

  return {
    volvo: workingState.volvo,
    fleet: workingState.fleet,
    dept: workingState.dept,
    message: `VOLVO (${volvoSheets.join(', ')}): ${sheetMsgs.join(' · ')}`,
  };
}

export async function importCamioaneWorkbook(
  file: File,
  mode: 'add' | 'rep',
  existing: FleetTruckMap
): Promise<{ fleet: FleetTruckMap; message: string; error?: string }> {
  const { rows, sheetName } = await readWorkbookSheet(file, ['MASINI', 'CAMIOANE']);
  return importCamioaneFromRows(rows, sheetName, mode, existing);
}

export async function importSoferiWorkbook(
  file: File,
  mode: 'add' | 'rep',
  existing: DriverDeptMap
): Promise<{ dept: DriverDeptMap; message: string; error?: string }> {
  const { rows, sheetName } = await readWorkbookSheet(file, ['SOFERI']);
  return importSoferiFromRows(rows, sheetName, mode, existing);
}

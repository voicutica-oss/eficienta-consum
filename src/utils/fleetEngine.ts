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
  DriverDeptHistoryMap,
  DriverDeptMap,
  DriverDiffItem,
  DriverEvolutionSummary,
  DriverMonthlyPoint,
  ExcludedDriverMap,
  FleetTruckMap,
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

export const STORAGE_KEY = 'consumflota';
export const LEGACY_STORAGE_KEY = 'cons';
export const SETTINGS_STORAGE_KEY = 'consumflota_settings_v2';
export const SECURITY_SETTINGS_KEY = 'consumflota_security_v1';
export const DEFAULT_SETTINGS: AnalysisSettings = {
  tonnageCoeff: 0.5,
  overLimitThreshold: 1.0,
  minKmScor: 500,
  minKmAnaliza2: 10000,
  comunitateMinDays: 15,
};
export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  pin: '1234',
  twoFactorCode: '998877',
  totpSecret: 'JBSWY3DPEHPK3PXP',
  totpEnabled: true,
  lockEnabled: true,
  autoLockMinutes: 15,
  privacyModeActive: false,
};

export const DEFAULT_DEPARTMENTS = ['EXTERN', 'INTERN', 'COMUNITATE'] as const;

export function normalizeDeptName(raw: unknown): string {
  if (raw == null) return '';
  return String(raw).trim().replace(/\s+/g, ' ').toUpperCase();
}

export function isNonOperationalDept(raw: unknown): boolean {
  const d = normalizeDeptName(raw);
  if (!d) return true;
  const clean = d
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\./g, '')
    .trim();
  return (
    clean === 'N/A' ||
    clean === 'NA' ||
    clean === 'N A' ||
    clean === '-' ||
    clean === '—' ||
    clean === 'PARCARE' ||
    clean === 'IN PARCARE' ||
    clean === 'PE PARCARE' ||
    clean === 'VANDUT' ||
    clean === 'VANDUTA' ||
    clean === 'VANDUTE' ||
    clean === 'VANDUTI' ||
    clean === 'ALT_CONSUM' ||
    clean === 'ALT CONSUM'
  );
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
    if (!meta || meta.vanduta) continue;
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

export function filterExcludedSoldTrucks(state: AppStorageState): AppStorageState {
  const excludedPlates = new Set<string>();
  for (const [pl, meta] of Object.entries(state.fleet)) {
    if (meta?.exclusDinCalcul) {
      excludedPlates.add(pl);
    }
  }
  const excludedDrivers = state.excludedDrivers || {};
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
      if (hasExcludedDrivers && excludedDrivers[norm(g.b)]) return false;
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
  'SARCINA MOTOR PONDERATA',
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

export function fmtRo(x: number | null | undefined, decimals = 1): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  return x.toLocaleString('ro-RO', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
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

export function resolveGitsEmptyConsumption(
  g: GitsRecord,
  fleet?: FleetTruckMap,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff,
  normRules?: NormRulesConfig,
  tripDept?: string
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
  const pl = plate(g.a);
  const fl = pl && fleet ? fleet[pl] : undefined;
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
  return null;
}

function compWithIndex(
  r: VolvoRawRow,
  state: AppStorageState,
  gitsByPlate: Map<string, IndexedGitsRecord[]> | null,
  tonnageCoeff = 0.5,
  minKmScor = 500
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
      const val = resolveGitsEmptyConsumption(
        g,
        state.fleet,
        tonnageCoeff,
        state.normRules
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
  const V = fl.n == null ? null : fl.n;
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
  const sorted = [...transitions].sort((a, b) =>
    a.effectiveDate.localeCompare(b.effectiveDate)
  );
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
  state: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays
): string {
  const tripDate = g.dp || g.ds;
  const driverDept = resolveDriverDeptAtDate(
    g.b,
    tripDate,
    state.dept,
    state.deptHistory
  );
  const truckDept = state.fleet[plate(g.a)]?.d || '';
  const dClean = !isNonOperationalDept(driverDept) ? normalizeDeptName(driverDept) : '';
  const tClean = !isNonOperationalDept(truckDept) ? normalizeDeptName(truckDept) : '';
  const base = dClean || tClean || 'EXTERN';

  if (base === 'INTERN') return 'INTERN';
  if (base === 'COMUNITATE') return 'COMUNITATE';
  if (base !== 'EXTERN') {
    return base;
  }

  const days = getTripDurationDays(g.dp, g.ds);
  if (days != null && days > comunitateMinDays) {
    return 'COMUNITATE';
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
  gits: GitsRecord[]
): { key: string; label: string }[] {
  const set = new Set<string>();
  for (const g of gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    if (mk) set.add(mk);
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
  respectAllOnly2025Rule = true
): GitsRecord[] {
  const months = Array.isArray(selectedMonths) ? selectedMonths : [selectedMonths];
  const isAll = !months.length || months.includes('ALL');

  if (isAll) {
    if (!respectAllOnly2025Rule || include2025) return gits;
    const hasNon2025 = gits.some((g) => {
      const mk = parseTripMonthKey(g.dp, g.ds);
      return Boolean(mk && !mk.startsWith('2025-'));
    });
    if (!hasNon2025) return gits;
    return gits.filter((g) => {
      const mk = parseTripMonthKey(g.dp, g.ds);
      return !mk || !mk.startsWith('2025-');
    });
  }

  const monthSet = new Set(months);
  return gits.filter((g) => {
    const mk = parseTripMonthKey(g.dp, g.ds);
    return Boolean(mk && monthSet.has(mk));
  });
}

export function filterStateByMonth(
  state: AppStorageState,
  selectedMonths: string | string[],
  include2025 = false
): AppStorageState {
  const months = Array.isArray(selectedMonths) ? selectedMonths : [selectedMonths];
  const isAll = !months.length || months.includes('ALL');

  if (isAll && include2025) return state;

  const monthlyGits = filterGitsRecordsByMonths(state.gits, months, include2025, true);
  if (isAll && monthlyGits.length === state.gits.length) return state;

  const accumulateKm = (list: GitsRecord[]) => {
    const pairMap = new Map<string, number>();
    const plateMap = new Map<string, number>();
    for (const g of list) {
      const pl = plate(g.a);
      if (!pl) continue;
      const km = g.km > 0 ? g.km : 0;
      plateMap.set(pl, (plateMap.get(pl) || 0) + km);
      const d1 = norm(g.b);
      const d2 = norm(g.c);
      if (d1) {
        const k1 = `${pl}|${d1}`;
        pairMap.set(k1, (pairMap.get(k1) || 0) + km);
      }
      if (d2 && d2 !== d1) {
        const k2 = `${pl}|${d2}`;
        pairMap.set(k2, (pairMap.get(k2) || 0) + km);
      }
    }
    return { pairMap, plateMap };
  };

  const { pairMap: monthlyPairKm, plateMap: monthlyPlateKm } = accumulateKm(monthlyGits);
  const explicit2025 = !isAll && months.some((m) => m.startsWith('2025-'));
  const baselineGits = filterGitsRecordsByMonths(
    state.gits,
    ['ALL'],
    include2025 || explicit2025,
    true
  );
  const { pairMap: baselinePairKm, plateMap: baselinePlateKm } = accumulateKm(baselineGits);
  const { pairMap: allPairKm, plateMap: allPlateKm } = accumulateKm(state.gits);

  // Pair Volvo rows with active trips in the selected period without dropping trucks that lack GITS pairings on 'ALL'
  const matchedRaw = state.volvo.filter((r) => {
    const pl = plate(r.c);
    const pk = `${pl}|${norm(swap(r.b))}`;
    if (allPairKm.has(pk)) {
      return monthlyPairKm.has(pk);
    }
    if (allPlateKm.has(pl)) {
      return monthlyPlateKm.has(pl);
    }
    return isAll;
  });

  // Detect whether state.volvo covers a broader multi-month period than monthlyGits
  let sumVolvoKm = 0;
  let sumMonthlyKm = 0;
  let sumBaselineKm = 0;
  let sumAllKm = 0;
  const seenPairs = new Set<string>();
  for (const r of matchedRaw) {
    const pl = plate(r.c);
    const pk = `${pl}|${norm(swap(r.b))}`;
    if (!allPairKm.has(pk)) continue;
    sumVolvoKm += r.d ?? 0;
    if (!seenPairs.has(pk)) {
      seenPairs.add(pk);
      sumMonthlyKm += monthlyPairKm.get(pk) || 0;
      sumBaselineKm += baselinePairKm.get(pk) || 0;
      sumAllKm += allPairKm.get(pk) || 0;
    }
  }

  const useAllAsRef =
    Math.abs(sumVolvoKm - sumAllKm) < Math.abs(sumVolvoKm - sumBaselineKm);
  const refPairKm = useAllAsRef ? allPairKm : baselinePairKm;
  const refPlateKm = useAllAsRef ? allPlateKm : baselinePlateKm;
  const sumRefKm = useAllAsRef ? sumAllKm : sumBaselineKm;

  const isVolvoBroaderThanSelection =
    sumRefKm > sumMonthlyKm * 1.05 &&
    Math.abs(sumVolvoKm - sumRefKm) < Math.abs(sumVolvoKm - sumMonthlyKm);

  const matchedVolvo = isVolvoBroaderThanSelection
    ? matchedRaw.map((r) => {
        const pl = plate(r.c);
        const pk = `${pl}|${norm(swap(r.b))}`;
        const hasPair = allPairKm.has(pk);
        const hasPlate = allPlateKm.has(pl);
        if (!hasPair && !hasPlate) {
          return r;
        }
        const mKm = hasPair ? monthlyPairKm.get(pk) || 0 : monthlyPlateKm.get(pl) || 0;
        const refKm = hasPair ? refPairKm.get(pk) || 0 : refPlateKm.get(pl) || 0;
        if (mKm <= 0) {
          return { ...r, d: 0 };
        }
        let scaledD: number;
        if (r.d != null && r.d > 0 && refKm > 0 && r.d <= refKm * 1.45) {
          scaledD = Math.round(r.d * Math.min(1, mKm / refKm));
        } else if (r.d != null && r.d > 0 && sumRefKm > 0) {
          const globalVolvoFactor = Math.max(0.7, Math.min(1.3, sumVolvoKm / sumRefKm));
          scaledD = Math.round(Math.min(r.d, mKm * globalVolvoFactor));
        } else {
          scaledD = Math.round(mKm);
        }
        return { ...r, d: scaledD };
      })
    : matchedRaw;

  return {
    ...state,
    gits: monthlyGits,
    volvo: matchedVolvo,
  };
}

export function computeMonthlyConsumptionTrend(
  gits: GitsRecord[],
  options?: {
    fleet?: FleetTruckMap;
    tonnageCoeff?: number;
    normRules?: NormRulesConfig;
  }
): MonthlyTrendPoint[] {
  const tonnageCoeff = options?.tonnageCoeff ?? DEFAULT_SETTINGS.tonnageCoeff;
  const buckets = new Map<string, GitsRecord[]>();
  for (const g of gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    if (!mk) continue;
    const list = buckets.get(mk) || [];
    list.push(g);
    buckets.set(mk, list);
  }

  const keys = Array.from(buckets.keys()).sort();
  const points: MonthlyTrendPoint[] = [];

  for (let i = 0; i < keys.length; i++) {
    const monthKey = keys[i];
    const list = buckets.get(monthKey) || [];
    const totalKm = sumKey(list, (g) => g.km);
    const totalLitri = sumKey(list, (g) => g.l);

    const validFull = list.filter((g) => g.full != null && g.full > 0 && g.km > 0);
    const kmFull = sumKey(validFull, (g) => g.km);
    const avgPlin =
      kmFull > 0
        ? validFull.reduce((s, g) => s + (g.full as number) * g.km, 0) / kmFull
        : null;

    let empNum = 0;
    let empDen = 0;
    for (const g of list) {
      if (g.km <= 0) continue;
      const empVal = resolveGitsEmptyConsumption(
        g,
        options?.fleet,
        tonnageCoeff,
        options?.normRules
      );
      if (empVal != null && empVal > 0) {
        empNum += empVal * g.km;
        empDen += g.km;
      }
    }
    const avgGol = empDen > 0 ? empNum / empDen : null;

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
    });
  }

  return points;
}

export function computeDriverMonthlyEvolution(
  state: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff
): {
  months: { monthKey: string; label: string; shortLabel: string }[];
  drivers: DriverEvolutionSummary[];
} {
  const monthKeySet = new Set<string>();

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
    deptWeights: {},
  });

  const driverMonthMap = new Map<string, Map<string, Bucket>>();
  const displayNames = new Map<string, string>();
  const driverDeptWeights = new Map<string, Record<string, number>>();

  for (const g of state.gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    if (!mk) continue;
    const rawDriver = (g.b || '').trim();
    const dKey = norm(rawDriver);
    if (!dKey) continue;

    monthKeySet.add(mk);
    if (!displayNames.has(dKey)) {
      displayNames.set(dKey, rawDriver);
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

    const km = g.km > 0 ? g.km : 0;
    const w = km > 0 ? km : 1;
    b.tripsCount += 1;
    b.totalKm += km;
    b.totalLitri += g.l || 0;

    const tripDept = resolveGitsTripDept(g, state, comunitateMinDays);
    const empVal =
      km > 0
        ? resolveGitsEmptyConsumption(
            g,
            state.fleet,
            tonnageCoeff,
            state.normRules,
            tripDept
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
    const truckNorm = state.fleet[plate(g.a)]?.n;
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

      const avgGol = b.golDen > 0 ? b.golNum / b.golDen : null;
      const avgPlin = b.plinDen > 0 ? b.plinNum / b.plinDen : null;
      const avgNormat = b.normDen > 0 ? b.normNum / b.normDen : null;
      const diffFromNorm =
        avgGol != null && avgNormat != null ? avgGol - avgNormat : null;
      const avgTon = b.tonDen > 0 ? b.tonNum / b.tonDen : null;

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

    // Resolve driver department: prefer explicit state.dept, else dominant trip dept
    const explicitDept = normalizeDeptName(state.dept[driverKey]);
    let resolvedDept = explicitDept || '';
    const dw = driverDeptWeights.get(driverKey) || {};
    if (!resolvedDept || resolvedDept === 'EXTERN' || isNonOperationalDept(resolvedDept)) {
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
      monthsMap,
    });
  }

  drivers.sort((a, b) => b.totalKm - a.totalKm || a.displayName.localeCompare(b.displayName));

  return { months, drivers };
}

export function getAvailableGitsYears(gits: GitsRecord[]): number[] {
  const years = new Set<number>();
  for (const g of gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    if (!mk) continue;
    const y = Number(mk.slice(0, 4));
    if (Number.isFinite(y)) years.add(y);
  }
  return Array.from(years).sort((a, b) => b - a);
}

export function computeAnnualReport(
  state: AppStorageState,
  year: number,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff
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
  }

  const monthBuckets = new Map<string, MonthBucket>();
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

  for (const g of state.gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    if (!mk || !mk.startsWith(prefix)) continue;

    const d = resolveGitsTripDept(g, state, comunitateMinDays);
    const km = g.km > 0 ? g.km : 0;
    const litri = g.l > 0 ? g.l : 0;
    const pl = plate(g.a);
    const dr = norm(g.b);
    const normVal = state.fleet[pl]?.n;

    totalTrips++;
    totalKm += km;
    totalLitri += litri;
    if (pl) allTrucks.add(pl);
    if (dr) allDrivers.add(dr);

    const da = ensureDeptAcc(d);
    da.tripsCount++;
    da.km += km;
    da.litri += litri;
    if (pl) da.trucks.add(pl);
    if (dr) da.drivers.add(dr);

    let mb = monthBuckets.get(mk);
    if (!mb) {
      mb = {
        kmTotal: 0,
        kmByDept: {},
        litriTotal: 0,
        golNumTotal: 0,
        golDenTotal: 0,
        plinNumTotal: 0,
        plinDenTotal: 0,
        golNumByDept: {},
        golDenByDept: {},
      };
      monthBuckets.set(mk, mb);
    }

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
            d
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

  const activeDepartments = baseDepts.filter(
    (d) =>
      d === 'EXTERN' ||
      d === 'INTERN' ||
      d === 'COMUNITATE' ||
      deptAcc[d].tripsCount > 0 ||
      (state.customDepartments || []).includes(d)
  );

  const byDept: Record<string, AnnualDeptMetrics> = {};
  for (const d of activeDepartments) {
    const a = deptAcc[d];
    const avgGol = a.golDen > 0 ? a.golNum / a.golDen : null;
    const avgNormat = a.normDen > 0 ? a.normNum / a.normDen : null;
    byDept[d] = {
      departament: d,
      tripsCount: a.tripsCount,
      km: Math.round(a.km),
      litri: Math.round(a.litri),
      avgPlin: a.plinDen > 0 ? a.plinNum / a.plinDen : null,
      avgGol,
      avgNormat,
      diffFromNorm: avgGol != null && avgNormat != null ? avgGol - avgNormat : null,
      avgTon: a.tonDen > 0 ? a.tonNum / a.tonDen : null,
      truckCount: a.trucks.size,
      driverCount: a.drivers.size,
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

  const months: AnnualMonthPoint[] = sortedMonths.map((monthKey) => {
    const mb = monthBuckets.get(monthKey)!;
    cumKmTotal += mb.kmTotal;
    cumLitriTotal += mb.litriTotal;
    cumGolNum += mb.golNumTotal;
    cumGolDen += mb.golDenTotal;
    cumPlinNum += mb.plinNumTotal;
    cumPlinDen += mb.plinDenTotal;

    const round2 = (v: number | null) =>
      v != null && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;

    const kmByDept: Record<string, number> = {};
    const avgGolByDept: Record<string, number | null> = {};
    const cumKmByDept: Record<string, number> = {};
    const cumAvgGolByDept: Record<string, number | null> = {};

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
    };
  });

  return {
    year,
    totalTrips,
    totalKm: Math.round(totalKm),
    totalLitri: Math.round(totalLitri),
    avgPlin: totalPlinDen > 0 ? totalPlinNum / totalPlinDen : null,
    avgGol: totalGolDen > 0 ? totalGolNum / totalGolDen : null,
    avgNormat: totalNormDen > 0 ? totalNormNum / totalNormDen : null,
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
  const tonnageCoeff = options?.tonnageCoeff ?? DEFAULT_SETTINGS.tonnageCoeff;
  const minKmScor = options?.minKmScor ?? DEFAULT_SETTINGS.minKmScor;
  const comunitateMinDays =
    options?.comunitateMinDays ?? DEFAULT_SETTINGS.comunitateMinDays;
  const overLimitThreshold =
    options?.overLimitThreshold ?? DEFAULT_SETTINGS.overLimitThreshold;

  const prefix = `${year}-`;
  const yearMonthsSet = new Set<string>();
  const availableYears = getAvailableGitsYears(state.gits);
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

  for (const g of state.gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    if (!mk || !mk.startsWith(prefix)) continue;

    const pl = plate(g.a);
    if (pl && state.fleet[pl]?.exclusDinCalcul) continue;

    const rawName = (g.b || '').trim() || (g.c || '').trim();
    const dKey = norm(rawName);
    if (!dKey) continue;
    if (!state.dept[dKey]) continue;
    if (state.liquidatedDrivers?.[dKey] || state.excludedDrivers?.[dKey]) continue;

    const tripDept = resolveGitsTripDept(g, state, comunitateMinDays);
    if (deptFilter !== 'ALL' && tripDept !== deptFilter) continue;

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
    acc.tripsCount += 1;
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
      truckAcc.tripsCount += 1;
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
            tripDept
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
    const ruleForTripDept = fl
      ? resolveAutoNormForTruck(
          fl.y,
          tripDept,
          state.normRules || DEFAULT_NORM_RULES,
          fl.altConsum
        )
      : null;
    const truckDeptClean = normalizeDeptName(fl?.d);
    const truckNorm =
      truckDeptClean && truckDeptClean !== tripDept && ruleForTripDept != null
        ? ruleForTripDept
        : fl?.n != null && fl.n > 0
          ? fl.n
          : ruleForTripDept;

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
      if (deptFilter !== 'ALL' && pl && !driverAcc.truckKm[pl]) {
        continue;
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
    const explicit = state.dept[acc.driverKey];
    const domTripDept =
      Object.entries(acc.deptWeights).sort((a, b) => b[1] - a[1])[0]?.[0] || 'EXTERN';
    const resolvedDept =
      deptFilter !== 'ALL'
        ? deptFilter
        : explicit && !isNonOperationalDept(explicit) && normalizeDeptName(explicit) !== 'EXTERN'
          ? normalizeDeptName(explicit)
          : domTripDept;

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
        tripsCount: ta.tripsCount,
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
      if (effectiveDiff <= -3.0) normScore = 100;
      else if (effectiveDiff <= 0) normScore = 64 + (-effectiveDiff / 3.0) * 36;
      else if (effectiveDiff <= 3.0) normScore = 64 - (effectiveDiff / 3.0) * 58;
      else normScore = 5;
    } else {
      const cons = c.avgGolGits ?? c.volvoGol ?? medianPoolGol;
      const relDiff = cons - medianPoolGol;
      if (relDiff <= -3.0) normScore = 96;
      else if (relDiff <= 0) normScore = 68 + (-relDiff / 3.0) * 28;
      else if (relDiff <= 4.0) normScore = 68 - (relDiff / 4.0) * 55;
      else normScore = 10;
    }
    normScore = clamp(normScore);

    // Pillar 2: Annual KM volume + real liters saved + tonnage compensation
    let volumeScore: number;
    const tonAdj =
      medianTon != null && c.avgTon != null && (c.diffFromNorm ?? 0) <= 0
        ? clamp((c.avgTon - medianTon) * 2.5, -3, 5)
        : 0;
    if (c.litersSaved != null) {
      const kmPart = (c.acc.totalKm / maxKm) * 45;
      const savedPart =
        c.litersSaved >= 0
          ? (c.litersSaved / maxSaved) * 50
          : clamp(10 + (c.litersSaved / maxSaved) * 20, 0, 10);
      volumeScore = clamp(kmPart + savedPart + tonAdj);
    } else {
      const kmPart = (c.acc.totalKm / maxKm) * 85;
      volumeScore = clamp(kmPart + 5 + tonAdj);
    }

    // Pillar 3: Month-to-month consistency & active month coverage
    const coverage = c.activeMonths / Math.max(1, totalYearMonths);
    const withinRatio =
      c.evalMonthsCount > 0 ? c.monthsWithinNorm / c.evalMonthsCount : 0.65;
    const stability =
      c.consistencyStdDev != null ? clamp(100 - c.consistencyStdDev * 24) : 65;
    const consistencyScore = clamp(
      coverage * 30 + withinRatio * 42 + stability * 0.28
    );

    // Pillar 4: Volvo Connect telemetry (when matched)
    let telemetryScore: number | null = null;
    if (c.volvoScore != null || c.ecoPct != null || c.cruisePct != null) {
      const scNorm = c.volvoScore != null ? clamp((c.volvoScore / 145) * 100) : 60;
      const ecoNorm = c.ecoPct != null ? clamp(c.ecoPct) : 60;
      const cruiseNorm = c.cruisePct != null ? clamp(c.cruisePct) : 60;
      const idleNorm =
        c.idleRate != null ? clamp(100 - Math.max(0, c.idleRate - 6) * 3.5) : 70;
      telemetryScore = clamp(
        scNorm * 0.5 + ecoNorm * 0.2 + cruiseNorm * 0.15 + idleNorm * 0.15
      );
    }

    // Pillar 5: Annual trend (improvement over the year + staying below normat)
    const slopePart =
      c.trendSlope != null ? clamp(68 - c.trendSlope * 14) : 65;
    const trendScore = clamp(
      c.diffFromNorm != null && c.diffFromNorm < 0
        ? slopePart * 0.75 + 25
        : slopePart * 0.85
    );

    const rigorousIndex =
      telemetryScore != null
        ? normScore * 0.4 +
          volumeScore * 0.2 +
          consistencyScore * 0.15 +
          telemetryScore * 0.15 +
          trendScore * 0.1
        : normScore * 0.46 +
          volumeScore * 0.24 +
          consistencyScore * 0.18 +
          trendScore * 0.12;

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
  const top3: AnnualTopDriverItem[] = scored.slice(0, 3).map((item, idx) => ({
    rank: (idx + 1) as 1 | 2 | 3,
    medal: medals[idx],
    driverKey: item.candidate.acc.driverKey,
    displayName: item.candidate.acc.displayName,
    dept: item.candidate.dept,
    primaryTruck: item.candidate.primaryTruck,
    primaryTruckYear: item.candidate.primaryTruckYear,
    trucks: item.candidate.trucks,
    totalKm: Math.round(item.candidate.acc.totalKm),
    tripsCount: item.candidate.acc.tripsCount,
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
  }));

  return {
    year,
    eligibleCount: eligible.length,
    totalActiveDriversInYear,
    minKmThreshold,
    minMonthsThreshold,
    hasVolvoTelemetry: hasAnyVolvo,
    top3,
  };
}

export function computeMonthlyTruckBreakdown(
  state: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays
): MonthlyTruckCountRow[] {
  const firstTripMonthByPlate = new Map<string, string>();
  const monthPlateWeights = new Map<string, Map<string, Record<string, number>>>();

  for (const g of state.gits) {
    const mk = parseTripMonthKey(g.dp, g.ds);
    const pl = plate(g.a);
    if (!mk || !pl) continue;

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
    const d = resolveGitsTripDept(g, state, comunitateMinDays);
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

    // Parked trucks from CAMIOANE list: unsold, no trips in monthKey, and already had their first trip <= monthKey
    const parkedPlates: string[] = [];
    for (const pl of fleetPlates) {
      const meta = state.fleet[pl];
      if (!meta || meta.vanduta) continue;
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
  minKmScor = 500
): ComputedVolvoRow[] {
  const gitsByPlate = buildGitsPlateIndex(state.gits);

  const base = state.volvo.map((r, idx) => {
    const c = compWithIndex(r, state, gitsByPlate, tonnageCoeff, minKmScor);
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
      D && r.f ? r.f * D : null, // Q (16)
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

export function computeAnalizaSummary(
  rows: ComputedVolvoRow[],
  state?: AppStorageState,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays,
  tonnageCoeff = DEFAULT_SETTINGS.tonnageCoeff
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
  const ensureDept = (d: string): DeptAcc => {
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
    if (!key) return;
    let rec = map.get(key);
    if (!rec) {
      rec = {};
      map.set(key, rec);
    }
    rec[d] = (rec[d] || 0) + Math.max(w, 0.001);
  };

  // Index GITS trips by (plate|driver) for proportional Volvo Connect attribution
  const gitsDeptsByPair = new Map<string, Record<DeptBucketKey, number>>();
  const gitsList = state?.gits || [];

  for (const g of gitsList) {
    const d = state ? resolveGitsTripDept(g, state, comunitateMinDays) : 'EXTERN';
    const b = ensureDept(d);
    b.tripsCount += 1;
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
            d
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

    const recordPairWeight = (driverKey: string) => {
      if (!pl || !driverKey) return;
      const pk = `${pl}|${driverKey}`;
      let rec = gitsDeptsByPair.get(pk);
      if (!rec) {
        rec = {};
        gitsDeptsByPair.set(pk, rec);
      }
      rec[d] = (rec[d] || 0) + w;
    };
    recordPairWeight(dr);
    if (g.c) recordPairWeight(norm(g.c));
  }

  for (const x of rows) {
    const pl = x.c.pl || plate(x.r.c);
    const dr = norm(x.c.name);
    const pk = `${pl}|${dr}`;
    const pairWeights = gitsDeptsByPair.get(pk);
    let totalPairWeight = 0;
    if (pairWeights) {
      for (const val of Object.values(pairWeights)) totalPairWeight += val;
    }

    const D = x.r.d ?? 0;

    const addVolvoShare = (d: DeptBucketKey, share: number, countRow: boolean) => {
      if (share <= 0) return;
      const b = ensureDept(d);
      if (countRow) b.rowCount += 1;
      const wKm = D * share;
      b.condusVolvoKm += wKm;
      if (wKm > 0 && x.r.l != null && x.r.l > 0) {
        b.litriVolvo += (wKm * x.r.l) / 100;
        b.plinVolvoNum += x.r.l * wKm;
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

    if (pairWeights && totalPairWeight > 0) {
      let dominantDept: DeptBucketKey = 'EXTERN';
      let maxW = -1;
      for (const [d, val] of Object.entries(pairWeights)) {
        if (val > maxW) {
          maxW = val;
          dominantDept = d;
        }
      }
      for (const [d, val] of Object.entries(pairWeights)) {
        if (val > 0) {
          addVolvoShare(d, val / totalPairWeight, d === dominantDept);
        }
      }
    } else {
      const candDriver = !isNonOperationalDept(x.c.at) ? normalizeDeptName(x.c.at) : '';
      const candTruck = !isNonOperationalDept(x.c.z) ? normalizeDeptName(x.c.z) : '';
      const fallbackDept: DeptBucketKey = candDriver || candTruck || 'EXTERN';
      addVolvoShare(fallbackDept, 1, true);
      const w = D > 0 ? D : 1;
      addWeight(plateDeptWeights, pl, fallbackDept, w);
      addWeight(driverDeptWeights, dr, fallbackDept, w);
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
      tripsCount: b.tripsCount,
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
  state?: Pick<AppStorageState, 'gits' | 'fleet' | 'dept' | 'deptHistory'>,
  comunitateMinDays = DEFAULT_SETTINGS.comunitateMinDays
): Analiza2Pair[] {
  const normalizedFilter = driverDeptFilter
    ? normalizeDeptName(driverDeptFilter) || 'ALL'
    : 'ALL';

  const activeRows = rows.filter((x) => {
    const k = norm(x.c.name);
    if (!k) return false;
    if (liquidatedDrivers?.[k]) return false;
    if (excludedDrivers?.[k]) return false;
    if (registeredDrivers && !registeredDrivers[k]) return false;
    return true;
  });

  // Resolve GITS trip departments per (plate|driver) and driver so COMUNITATE & deptHistory work in analiza 2
  const pairTripDepts = new Map<string, Set<string>>();
  const driverTripDepts = new Map<string, Set<string>>();
  if (state && state.gits.length > 0) {
    const fullLike: AppStorageState = {
      gits: state.gits,
      volvo: [],
      fleet: state.fleet,
      dept: state.dept,
      deptHistory: state.deptHistory,
    };
    for (const g of state.gits) {
      const td = resolveGitsTripDept(g, fullLike, comunitateMinDays);
      const pl = plate(g.a);
      const d1 = norm(g.b);
      if (d1) {
        let ds = driverTripDepts.get(d1);
        if (!ds) {
          ds = new Set<string>();
          driverTripDepts.set(d1, ds);
        }
        ds.add(td);
        if (pl) {
          const pk = `${pl}|${d1}`;
          let ps = pairTripDepts.get(pk);
          if (!ps) {
            ps = new Set<string>();
            pairTripDepts.set(pk, ps);
          }
          ps.add(td);
        }
      }
      if (g.c) {
        const d2 = norm(g.c);
        if (d2) {
          let ds = driverTripDepts.get(d2);
          if (!ds) {
            ds = new Set<string>();
            driverTripDepts.set(d2, ds);
          }
          ds.add(td);
          if (pl) {
            const pk = `${pl}|${d2}`;
            let ps = pairTripDepts.get(pk);
            if (!ps) {
              ps = new Set<string>();
              pairTripDepts.set(pk, ps);
            }
            ps.add(td);
          }
        }
      }
    }
  }

  const rowMatchesDept = (x: ComputedVolvoRow): boolean => {
    if (normalizedFilter === 'ALL') return true;
    const atDept = normalizeDeptName(x.c.at);
    if (atDept === normalizedFilter) return true;
    const dk = norm(x.c.name);
    const pk = `${x.c.pl}|${dk}`;
    const pSet = pairTripDepts.get(pk);
    if (pSet && pSet.has(normalizedFilter)) return true;
    const dSet = driverTripDepts.get(dk);
    if (!pSet && dSet && dSet.has(normalizedFilter)) return true;
    return false;
  };

  const yearSet = new Set<number>();
  for (const x of activeRows) {
    if (x.c.an != null && Number.isFinite(x.c.an)) {
      yearSet.add(x.c.an);
    }
  }
  const rankingYears = Array.from(yearSet).sort((a, b) => b - a);
  if (rankingYears.length === 0) {
    rankingYears.push(new Date().getFullYear());
  }

  const ok = (x: ComputedVolvoRow) => x.c.emp != null && x.c.V != null;
  const df = (x: ComputedVolvoRow) => (x.c.emp as number) - (x.c.V as number);
  const sc = (x: ComputedVolvoRow) => x.c.sc;

  const pickTop = (
    cond: (x: ComputedVolvoRow) => boolean,
    ord: (a: ComputedVolvoRow, b: ComputedVolvoRow) => number,
    lim: number | number[]
  ): Analiza2RowItem[] => {
    let collected: ComputedVolvoRow[] = [];
    const deptEligible = activeRows.filter(
      (x) => rowMatchesDept(x) && (x.r.d ?? 0) >= minKmAnaliza2 && cond(x)
    );

    rankingYears.forEach((y, k) => {
      const limit = Array.isArray(lim) ? (lim[k] !== undefined ? lim[k] : lim[lim.length - 1]) : lim;
      const matches = deptEligible
        .filter((x) => x.c.an === y)
        .sort(ord)
        .slice(0, limit);
      collected = collected.concat(matches);
    });
    const nullMatches = deptEligible.filter((x) => x.c.an == null).sort(ord).slice(0, 3);
    collected = collected.concat(nullMatches);

    return collected.map((x, idx) => ({
      nrCrt: idx + 1,
      numeSofer: x.c.name,
      nrCamion: x.c.pl,
      scorGeneral: x.c.sc,
      consumVolvo: x.c.W,
      consumGits: x.c.emp,
      consumNormat: x.c.V,
      anFabricatie: x.c.an,
      km: x.r.d ?? 0,
    }));
  };

  return [
    {
      id: 'pair-1',
      leftTitle: 'top 3 in functie de an fabricatie cei mai buni PUNCTAJ+CONSUM',
      leftRows: pickTop(
        (x) => ok(x) && (sc(x) ?? -Infinity) > 100 && (x.c.emp as number) <= (x.c.V as number) + 1,
        (a, b) => (a.c.emp as number) - (b.c.emp as number),
        [3, 3, 3, 3, 1, 1]
      ),
      rightTitle:
        'top slab 3 in functie de an fabricatie potrivit (INTRE 1 SI 2 LITRI DAR NOTA OK)',
      rightRows: pickTop(
        (x) => ok(x) && (sc(x) ?? -Infinity) > 100 && df(x) >= 1 && df(x) <= 2,
        (a, b) => df(b) - df(a),
        3
      ),
    },
    {
      id: 'pair-2',
      leftTitle: 'top 3 in functie de an fabricatie cosumuri bune dar scor mic',
      leftRows: pickTop(
        (x) => ok(x) && (sc(x) ?? -Infinity) > 100 && df(x) > 0 && df(x) <= 1,
        (a, b) => (a.c.emp as number) - (b.c.emp as number),
        3
      ),
      rightTitle:
        'top slab 3 in functie de an fabricatie slabuti (AU SUB 2 LITRI DIFERENTA DAR AU SI PUNTAJ MIC)',
      rightRows: pickTop(
        (x) =>
          ok(x) &&
          sc(x) != null &&
          (sc(x) as number) < 100 &&
          (x.c.emp as number) > 0 &&
          (x.c.V as number) > 0 &&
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
        (x) => ok(x) && df(x) >= 0 && df(x) <= 1,
        (a, b) => (b.c.W ?? -Infinity) - (a.c.W ?? -Infinity),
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
  if (f.vanduta) return '';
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
    const ts = getTruckState(pl, state.fleet);
    if (ts === 'mis') missingTrucks.add(pl);
    else if (ts === 'inc') incompleteTrucks.add(pl);

    const k = norm(swap(r.b));
    if (
      !state.excludedDrivers?.[k] &&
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

export function loadStorageState(): { state: AppStorageState; hadStoredKey: boolean } {
  const base: AppStorageState = {
    gits: [],
    volvo: [],
    fleet: {},
    dept: {},
    deptHistory: {},
    liquidatedDrivers: {},
    excludedDrivers: {},
    normRules: DEFAULT_NORM_RULES,
    customDepartments: [],
  };
  try {
    const rawPrimary = localStorage.getItem(STORAGE_KEY);
    const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    const raw = rawPrimary ?? rawLegacy;
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        state: {
          gits: Array.isArray(parsed.gits) ? parsed.gits : [],
          volvo: Array.isArray(parsed.volvo) ? parsed.volvo : [],
          fleet: parsed.fleet && typeof parsed.fleet === 'object' ? parsed.fleet : {},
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
          normRules:
            parsed.normRules && typeof parsed.normRules === 'object'
              ? {
                  years: Array.isArray(parsed.normRules.years)
                    ? parsed.normRules.years
                    : DEFAULT_NORM_RULES.years,
                  rules:
                    parsed.normRules.rules && typeof parsed.normRules.rules === 'object'
                      ? parsed.normRules.rules
                      : DEFAULT_NORM_RULES.rules,
                  autoApply:
                    typeof parsed.normRules.autoApply === 'boolean'
                      ? parsed.normRules.autoApply
                      : true,
                }
              : DEFAULT_NORM_RULES,
          customDepartments: Array.isArray(parsed.customDepartments)
            ? parsed.customDepartments.filter((x: unknown): x is string => typeof x === 'string')
            : [],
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
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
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

function parseGitsMatrix(rows: unknown[][]): GitsRecord[] {
  const h = findHeaderRow(rows, 'INMATRICULARE');
  if (h < 0) return [];
  const out: GitsRecord[] = [];
  for (const r of rows.slice(h + 1)) {
    if (!r || !r[0]) continue;
    const pl = String(r[0]).trim();
    if (!pl || norm(pl) === 'TOTAL' || norm(pl) === 'TOTAL GENERAL') continue;
    out.push({
      a: pl,
      b: String(r[1] ?? '').trim(),
      c: String(r[2] ?? '').trim(),
      dp: formatGitsDateValue(r[3]),
      ds: formatGitsDateValue(r[4]),
      km: parseNum(r[5]) || 0,
      l: parseNum(r[6]) || 0,
      full: parseNum(r[7]),
      emp: parseNum(r[8]),
      t: parseNum(r[9]) || 0,
    });
  }
  return out;
}

export async function detectWorkbookSheets(file: File): Promise<DetectedWorkbookSheets> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const matched: DetectedWorkbookSheets['matched'] = {};

  for (const name of wb.SheetNames) {
    const nName = norm(name);
    if (!matched.gits && nName === 'GITS') {
      matched.gits = name;
    } else if (!matched.volvo && (nName === 'IMPORT VOLVO' || nName === 'VOLVO')) {
      matched.volvo = name;
    } else if (!matched.camioane && (nName === 'CAMIOANE' || nName === 'MASINI')) {
      matched.camioane = name;
    } else if (!matched.soferi && nName === 'SOFERI') {
      matched.soferi = name;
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
    [plate(g.a), norm(g.b), g.dp, g.ds, g.km, g.l].join('|');

  if (mode === 'add') {
    const seen = new Set(existing.map(key));
    const added = out.filter((g) => {
      const k = key(g);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return {
      gits: existing.concat(added),
      message: `GITS (${sheetName}): adăugate ${added.length} curse (${out.length - added.length} duplicate ignorate).`,
    };
  }

  return {
    gits: out,
    message: `GITS (${sheetName}): înlocuit cu ${out.length} curse.`,
  };
}

function importVolvoFromRows(
  rows: unknown[][],
  sheetName: string,
  mode: 'add' | 'rep',
  currentState: AppStorageState
): {
  volvo: VolvoRawRow[];
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  message: string;
  error?: string;
} {
  const h = findHeaderRow(rows, 'VEHICUL');
  if (h < 0) {
    return {
      volvo: currentState.volvo,
      fleet: currentState.fleet,
      dept: currentState.dept,
      message: '',
      error: `Foaia ${sheetName}: nu găsesc coloana „Vehicule”.`,
    };
  }

  const H = (rows[h] || []).map(norm);
  const c = H.findIndex((x) => x.includes('VEHICUL'));
  const col = (t: string) => H.indexOf(t);

  const cN = col('CONSUM GOL NORMAT');
  const cY = col('AN FABRICARIE') >= 0 ? col('AN FABRICARIE') : col('AN FABRICATIE');
  const cZ = col('DEPARTAMENT');
  const cT = col('DEPARTAMENT SOFER');

  const nextVolvo: VolvoRawRow[] = mode === 'rep' ? [] : [...currentState.volvo];
  const nextFleet: FleetTruckMap = { ...currentState.fleet };
  const nextDept: DriverDeptMap = { ...currentState.dept };

  const seen = new Set(
    nextVolvo.map((k) => [norm(k.b), plate(k.c), k.d, k.i, k.k].join('|'))
  );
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
    const o: VolvoRawRow = {
      b: String(r[c - 1] ?? '').trim(),
      c: String(r[c]).trim(),
      z: id,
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

    const key = [norm(o.b), plate(o.c), o.d, o.i, o.k].join('|');
    if (seen.has(key)) {
      dup++;
      continue;
    }
    seen.add(key);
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
    message: `IMPORT VOLVO (${sheetName}): ${
      mode === 'rep' ? 'înlocuit cu ' : 'adăugate '
    }${add} rânduri${dup ? ` (${dup} duplicate ignorate)` : ''}.`,
  };
}

function parseCamioaneMatrix(rows: unknown[][]): FleetTruckMap {
  const parsed: FleetTruckMap = {};
  rows.forEach((r) => {
    if (!r || !r[0]) return;
    const pl = plate(r[0]);
    if (!/\d/.test(pl)) return;
    const y = parseNum(r[1]);
    const nVal = parseNum(r[2]);
    const d = r[3] ? String(r[3]).trim().toUpperCase() : '';
    if (y == null && nVal == null && !d) return;
    parsed[pl] = { y, n: nVal, d };
  });
  return parsed;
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

function parseSoferiMatrix(rows: unknown[][]): DriverDeptMap {
  const parsed: DriverDeptMap = {};
  if (!rows || rows.length === 0) return parsed;

  let headerRowIdx = -1;
  let fullNameCol = -1;
  let numeCol = -1;
  let prenumeCol = -1;
  let deptCol = -1;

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

      const depUpper =
        deptCol >= 0 ? cleanSoferiDeptToken(r[deptCol]) || 'EXTERN' : 'EXTERN';
      parsed[nKey] = depUpper;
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
    parsed[nKey] = depUpper;
  }

  return parsed;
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
      if (sameY && sameN && sameD) {
        unchangedCount++;
      } else {
        items.push({
          key,
          kind: 'modified',
          incoming: {
            ...inc,
            altConsum: ex.altConsum,
            vanduta: ex.vanduta,
            exclusDinCalcul: ex.exclusDinCalcul,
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

function diffSoferi(parsed: DriverDeptMap, existing: DriverDeptMap) {
  const items: DriverDiffItem[] = [];
  let unchangedCount = 0;

  for (const [key, incDept] of Object.entries(parsed)) {
    const exDept = existing[key];
    if (exDept == null) {
      items.push({ key, kind: 'new', incomingDept: incDept });
    } else if ((exDept || '') === incDept) {
      unchangedCount++;
    } else {
      items.push({
        key,
        kind: 'modified',
        incomingDept: incDept,
        existingDept: exDept,
      });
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
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const matched: DetectedWorkbookSheets['matched'] = {};

  for (const name of wb.SheetNames) {
    const nName = norm(name);
    if (!matched.gits && nName === 'GITS') {
      matched.gits = name;
    } else if (!matched.volvo && (nName === 'IMPORT VOLVO' || nName === 'VOLVO')) {
      matched.volvo = name;
    } else if (!matched.camioane && (nName === 'CAMIOANE' || nName === 'MASINI')) {
      matched.camioane = name;
    } else if (!matched.soferi && nName === 'SOFERI') {
      matched.soferi = name;
    }
  }

  const detected: DetectedWorkbookSheets = {
    allSheetNames: wb.SheetNames,
    matched,
  };

  const toRows = (sheetName: string): unknown[][] =>
    XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], {
      header: 1,
      defval: null,
      raw: true,
    });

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
    const parsedDrivers = parseSoferiMatrix(toRows(sofSheet));
    if (Object.keys(parsedDrivers).length > 0) {
      diffPreview.soferi = diffSoferi(parsedDrivers, currentState.dept);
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
    if (nName === 'IMPORT VOLVO' || nName === 'VOLVO' || findHeaderRow(rows, 'VEHICUL') >= 0) {
      const hIdx = findHeaderRow(rows, 'VEHICUL');
      const H = (rows[hIdx >= 0 ? hIdx : 0] || []).map(norm);
      const c = H.findIndex((x) => x.includes('VEHICUL'));
      if (c >= 0) {
        for (const r of rows.slice((hIdx >= 0 ? hIdx : 0) + 1)) {
          if (r && r[c]) {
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
    .filter((dr) => !currentState.liquidatedDrivers?.[dr] && !incomingDrivers.has(dr))
    .sort();

  if (absentTrucks.length > 0) diffPreview.absentTrucks = absentTrucks;
  if (absentDrivers.length > 0) diffPreview.absentDrivers = absentDrivers;

  return {
    detected,
    diffPreview,
    defaultSelectedTruckDiffs: diffPreview.camioane
      ? diffPreview.camioane.items.map((i) => i.key)
      : [],
    defaultSelectedDriverDiffs: diffPreview.soferi
      ? diffPreview.soferi.items.map((i) => i.key)
      : [],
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
      next[pl] = prevMeta
        ? {
            ...inc,
            altConsum: prevMeta.altConsum,
            vanduta: prevMeta.vanduta,
            exclusDinCalcul: prevMeta.exclusDinCalcul,
          }
        : inc;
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
    next[item.key] = {
      ...item.incoming,
      altConsum: existing[item.key]?.altConsum,
      vanduta: existing[item.key]?.vanduta,
      exclusDinCalcul: existing[item.key]?.exclusDinCalcul,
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
  selectedDiffKeys?: Set<string>
): { dept: DriverDeptMap; message: string; error?: string } {
  const parsed = parseSoferiMatrix(rows);
  const count = Object.keys(parsed).length;
  if (!count) {
    return {
      dept: existing,
      message: '',
      error: `Foaia ${sheetName}: nu am găsit șoferi (nume prenume, departament).`,
    };
  }

  if (mode === 'rep') {
    return {
      dept: parsed,
      message: `SOFERI (${sheetName}): înlocuit cu ${count} șoferi.`,
    };
  }

  const { items, unchangedCount } = diffSoferi(parsed, existing);
  const next = { ...existing };
  let appliedNew = 0;
  let appliedMod = 0;

  for (const item of items) {
    if (selectedDiffKeys && !selectedDiffKeys.has(item.key)) continue;
    next[item.key] = item.incomingDept;
    if (item.kind === 'new') appliedNew++;
    else appliedMod++;
  }

  const ignoredCount = unchangedCount + (items.length - appliedNew - appliedMod);
  return {
    dept: next,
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
    selectedAbsentTrucksToSell?: Set<string>;
    selectedAbsentDriversToLiquidate?: Set<string>;
  }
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

  // Process master tables first so Volvo import sees updated trucks/drivers
  if (selectedTargets.includes('camioane')) {
    const sn = findSheet(['CAMIOANE', 'MASINI']);
    if (!sn) {
      errors.push('Nu am găsit foaia CAMIOANE / MASINI în fișier.');
    } else {
      const res = importCamioaneFromRows(
        toRows(sn),
        sn,
        mode,
        workingState.fleet,
        selection?.selectedTruckDiffs
      );
      if (res.error) errors.push(res.error);
      else {
        let importedFleet = res.fleet;
        if (workingState.normRules?.autoApply) {
          importedFleet = applyNormRulesToFleet(
            importedFleet,
            workingState.normRules,
            'missing_only'
          ).fleet;
        }
        workingState = { ...workingState, fleet: importedFleet };
        messages.c = res.message;
        okSummaries.push(res.message);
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
        selection?.selectedDriverDiffs
      );
      if (res.error) errors.push(res.error);
      else {
        workingState = { ...workingState, dept: res.dept };
        messages.s = res.message;
        okSummaries.push(res.message);
      }
    }
  }

  if (selectedTargets.includes('gits')) {
    const sn = findSheet(['GITS']);
    if (!sn) {
      errors.push('Nu am găsit foaia GITS în fișier.');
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
    const sn = findSheet(['IMPORT VOLVO', 'VOLVO']);
    if (!sn) {
      errors.push('Nu am găsit foaia IMPORT VOLVO în fișier.');
    } else {
      const res = importVolvoFromRows(toRows(sn), sn, mode, workingState);
      if (res.error) errors.push(res.error);
      else {
        workingState = {
          ...workingState,
          volvo: res.volvo,
          fleet: res.fleet,
          dept: res.dept,
        };
        messages.v = res.message;
        okSummaries.push(res.message);
      }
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
  currentState: AppStorageState
): Promise<{
  volvo: VolvoRawRow[];
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  message: string;
  error?: string;
}> {
  const { rows, sheetName } = await readWorkbookSheet(file, ['IMPORT VOLVO', 'VOLVO']);
  return importVolvoFromRows(rows, sheetName, mode, currentState);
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

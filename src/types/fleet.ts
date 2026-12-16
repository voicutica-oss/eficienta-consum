export type SheetTab =
  | 'dashboard'
  | 'evolutie_soferi'
  | 'analiza'
  | 'analiza2'
  | 'costuri'
  | 'volvo'
  | 'gits'
  | 'camioane'
  | 'soferi'
  | 'import';

export type RowStatus = 'Economie' | 'Normal' | 'Depășire' | 'Fără normă';

export interface CostCalculatorConfig {
  activeTrucks: number;
  activeDrivers: number;
  avgKmPerTruckMonth: number;
  avgConsumptionL100: number;
  dieselPriceNetEur: number;
  adBluePerKmEur: number;
  tollPerKmEur: number;
  leasingYears: number;
  leasingPct: number;
  leasingTractorEurMonth: number;
  leasingTrailerEurMonth: number;
  rcaEurYear: number;
  cascoEurYear: number;
  cascoProgressive?: boolean;
  cascoDropPctPerYear?: number;
  cascoMinPct?: number;
  cmrEurYear: number;
  driverSalaryEurMonth: number;
  driverDiurnaEurMonth: number;
  tesaTotalEurMonth: number;
  volvoServiceEurMonth: number;
  tiresEurMonth: number;
  otherFixedEurMonth: number;
  emptyKmPct: number;
  targetMarginPct: number;
  includeFeb2027Excise: boolean;
  include2028Ets2: boolean;
}

export interface AnalysisSettings {
  tonnageCoeff: number;
  overLimitThreshold: number;
  minKmScor: number;
  minKmAnaliza2: number;
  comunitateMinDays: number;
  disableComunitateDurationRule?: boolean;
  chartDepts?: Record<string, boolean>;
}

export interface SecuritySettings {
  pin: string;
  twoFactorCode: string;
  totpSecret: string;
  totpEnabled: boolean;
  lockEnabled: boolean;
  autoLockMinutes: number;
  privacyModeActive: boolean;
  codeProtectionEnabled?: boolean;
  codeProtectionPassword?: string;
}

export interface DriverDeptTransition {
  fromDept: string;
  toDept: string;
  effectiveDate: string; // YYYY-MM-DD
}

export type DriverDeptHistoryMap = Record<string, DriverDeptTransition[]>;

export interface MonthlyTrendPoint {
  monthKey: string;
  label: string;
  shortLabel: string;
  tripsCount: number;
  totalKm: number;
  totalLitri: number;
  avgPlin: number | null;
  avgGol: number | null;
  deltaPlinPct: number | null;
  deltaGolPct: number | null;
  deltaGolL100: number | null;
  volvoKm?: number;
  volvoLitri?: number;
  volvoAvgPlin?: number | null;
  volvoAvgGol?: number | null;
  truckCount?: number;
  activeTruckCount?: number;
  volvoActiveTruckCount?: number;
  driverCount?: number;
  activeDriverCount?: number;
}

export interface DriverMonthlyPoint {
  monthKey: string;
  shortLabel: string;
  label: string;
  tripsCount: number;
  totalKm: number;
  totalLitri: number;
  avgGol: number | null;
  avgPlin: number | null;
  avgNormat: number | null;
  diffFromNorm: number | null;
  avgTon: number | null;
  deltaGolPrev: number | null;
  volvoKm?: number;
  volvoLitri?: number;
  volvoAvgGol?: number | null;
  volvoAvgPlin?: number | null;
}

export interface DriverEvolutionSummary {
  driverKey: string;
  displayName: string;
  dept: string;
  isLiquidated: boolean;
  activeMonthsCount: number;
  totalTrips: number;
  totalKm: number;
  overallAvgGol: number | null;
  overallAvgPlin: number | null;
  overallAvgNormat: number | null;
  overallDiffNorm: number | null;
  latestAvgGol: number | null;
  latestDeltaGol: number | null;
  overallSlopeGol: number | null; // last active month minus first active month
  overallVolvoKm?: number;
  overallVolvoAvgGol?: number | null;
  overallVolvoAvgPlin?: number | null;
  monthsMap: Record<string, DriverMonthlyPoint>;
  deptsInvolved?: string[];
}

export interface NormRulesConfig {
  years: number[];
  rules: Record<string, number>; // `${year}|${dept}` -> normat L/100
  autoApply: boolean;
}

export interface AnnualDeptMetrics {
  departament: string;
  tripsCount: number;
  km: number;
  litri: number;
  avgPlin: number | null;
  avgGol: number | null;
  avgNormat: number | null;
  diffFromNorm: number | null;
  avgTon: number | null;
  truckCount: number;
  driverCount: number;
  volvoKm?: number;
  volvoLitri?: number;
  volvoAvgPlin?: number | null;
  volvoAvgGol?: number | null;
}

export interface AnnualMonthPoint {
  monthKey: string;
  shortLabel: string;
  label: string;
  kmTotal: number;
  kmExtern: number;
  kmIntern: number;
  kmComunitate: number;
  kmByDept: Record<string, number>;
  avgGolByDept: Record<string, number | null>;
  litriTotal: number;
  avgGolMonth: number | null;
  cumKmTotal: number;
  cumKmExtern: number;
  cumKmIntern: number;
  cumKmComunitate: number;
  cumKmByDept: Record<string, number>;
  cumLitriTotal: number;
  cumAvgGolTotal: number | null;
  cumAvgPlinTotal: number | null;
  cumAvgGolExtern: number | null;
  cumAvgGolIntern: number | null;
  cumAvgGolComunitate: number | null;
  cumAvgGolByDept: Record<string, number | null>;
  volvoKmTotal?: number;
  volvoKmByDept?: Record<string, number>;
  volvoLitriTotal?: number;
  volvoAvgGolMonth?: number | null;
  volvoAvgPlinMonth?: number | null;
  volvoAvgGolByDept?: Record<string, number | null>;
  cumVolvoKmTotal?: number;
  cumVolvoKmByDept?: Record<string, number>;
  cumVolvoLitriTotal?: number;
  cumVolvoAvgGolTotal?: number | null;
  cumVolvoAvgPlinTotal?: number | null;
  cumVolvoAvgGolByDept?: Record<string, number | null>;
}

export interface AnnualReportData {
  year: number;
  totalTrips: number;
  totalKm: number;
  totalLitri: number;
  avgPlin: number | null;
  avgGol: number | null;
  avgNormat: number | null;
  volvoTotalKm?: number;
  volvoTotalLitri?: number;
  volvoAvgPlin?: number | null;
  volvoAvgGol?: number | null;
  truckCount: number;
  driverCount: number;
  departments: string[];
  byDept: Record<string, AnnualDeptMetrics>;
  months: AnnualMonthPoint[];
}

export interface MonthlyTruckCountRow {
  monthKey: string;
  label: string;
  shortLabel: string;
  totalTrucks: number;
  activeTrucks: number;
  externCount: number;
  internCount: number;
  comunitateCount: number;
  deptCounts: Record<string, number>;
  parkedCount: number;
  soldWithTripsCount: number;
  parkedPlates: string[];
  soldActivePlates: string[];
}

export interface AnnualTopDriverTruckRef {
  plate: string;
  year: number | null;
  km: number;
  tripsCount: number;
  avgGolGits: number | null;
  normat: number | null;
}

export interface DriverDeptChangePrompt {
  id: string;
  kind?: 'truck_switch' | 'trip_mismatch';
  driverKey: string;
  prevPlate: string;
  newPlate: string;
  fromDept: string;
  toDept: string;
  effectiveDate: string; // YYYY-MM-DD
  tripKey?: string;
  tripDateLabel?: string;
  tripKm?: number;
  driverNormL100?: number | null;
  truckNormL100?: number | null;
}

export interface DriverDeptChangeResolution {
  promptId: string;
  driverKey: string;
  newPlate: string;
  tripKey?: string;
  targetTripCalcDept?: string;
  targetDriverDept?: string;
  targetTruckDept?: string;
  effectiveDate: string;
}

export type TripDeptApplyScope = 'trip_only' | 'move_truck' | 'move_driver' | 'move_both';

export interface AnnualTopDriverItem {
  rank: number;
  medal: 'AUR' | 'ARGINT' | 'BRONZ' | null;
  driverKey: string;
  displayName: string;
  dept: string;
  primaryTruck: string;
  primaryTruckYear: number | null;
  trucks: AnnualTopDriverTruckRef[];
  totalKm: number;
  tripsCount: number;
  activeMonths: number;
  totalYearMonths: number;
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
  rigorousIndex: number;
  breakdown: {
    normScore: number;
    volumeScore: number;
    consistencyScore: number;
    telemetryScore: number | null;
    trendScore: number;
  };
}

export interface AnnualTopDriversResult {
  year: number;
  eligibleCount: number;
  totalActiveDriversInYear: number;
  minKmThreshold: number;
  minMonthsThreshold: number;
  hasVolvoTelemetry: boolean;
  top3: AnnualTopDriverItem[];
  runnersUp: AnnualTopDriverItem[];
}

export interface GitsRecord {
  a: string; // Nr inmatriculare
  b: string; // Sofer
  c: string; // Sofer rezerva
  dp: string; // Data plecare
  ds: string; // Data sosire
  km: number; // KM parcursi
  l: number; // Litri consumati
  full: number | null; // Consum plin
  emp: number | null; // Consum gol
  t: number; // Tonaj mediu / km
  tara?: string; // Tara destinatie (gol = Comunitate cand coloana Tara exista in GITS)
  calcDept?: string; // Departament consum ales explicit pentru aceasta cursa (ex. INTERN / EXTERN)
  calcMonthKey?: string; // Runtime slice YYYY-MM pentru curse Comunitate impartite pe luni
  splitFraction?: number; // Proportia zilelor din luna respectiva fata de total zile pe foaie
}

export interface VolvoRawRow {
  b: string; // Raw Şoferi (First Last)
  c: string; // Vehicule (plate)
  z: number; // Batch import timestamp ID
  monthKey?: string; // Optional YYYY-MM parsed from sheet name
  d: number | null; // Condus (km)
  e: number | null; // Control viteză de croazieră (%)
  f: number | null; // Sarcină motor (%)
  g: number | null; // Modul de conducere Economie (%)
  h: number | null; // % distanță în rulare liberă (%)
  i: number | null; // Medie combustibil la condus (l/100 km)
  j: number | null; // Medie combustibil control viteză de croazieră (l/100 km)
  k: number | null; // Mers la ralanti (l)
  l: number | null; // Medie diesel cu motorul pornit (l/100 km)
  m: number | null; // Greutate ridicată vehicul (%)
  n: number | null; // Anticipare și frânare
  o: number | null; // Total opriri (cantitate)
  p: number | null; // Total utilizare frâne (cantitate)
  litriVolvoAbs?: number | null; // Litri consumati Volvo from Column Q
}

export interface FleetTruckMeta {
  y?: number | null; // An fabricatie
  n?: number | null; // Consum gol normat (V)
  d?: string; // Departament camion (INTERN | EXTERN | COMUNITATE | ALT_CONSUM)
  altConsum?: boolean; // Foloseste regula ALT CONSUM in loc de departament
  vanduta?: boolean; // Masina vanduta (exclude din alerte N/A)
  exclusDinCalcul?: boolean; // Exclude masina complet din calcule/rapoarte
}

export type FleetTruckMap = Record<string, FleetTruckMeta>;
export type DriverDeptMap = Record<string, string>;
export type LiquidatedDriverMap = Record<string, boolean>;
export type ExcludedDriverMap = Record<string, boolean>;

export interface MonthlyFuelPriceEntry {
  dieselPriceNetEur?: number;
  adBluePerKmEur?: number;
}
/** Keyed by 'YYYY-MM' (fleet-wide month) or 'DEPT::YYYY-MM' (department-specific month override) */
export type MonthlyFuelPriceMap = Record<string, MonthlyFuelPriceEntry>;

export interface MonthlyFinancialEntry {
  revenueEur?: number; // Venit lunar (EUR)
  expenseEur?: number; // Cheltuială lunară (EUR)
  note?: string;       // Observații opționale
}
/** Keyed by 'YYYY-MM' (fleet-wide month) or 'DEPT::YYYY-MM' (department-specific month override) */
export type MonthlyFinancialMap = Record<string, MonthlyFinancialEntry>;

export interface AppStorageState {
  gits: GitsRecord[];
  volvo: VolvoRawRow[];
  fleet: FleetTruckMap;
  dept: DriverDeptMap;
  deptHistory?: DriverDeptHistoryMap;
  liquidatedDrivers?: LiquidatedDriverMap;
  excludedDrivers?: ExcludedDriverMap;
  normRules?: NormRulesConfig;
  customDepartments?: string[];
  monthlyFuelPrices?: MonthlyFuelPriceMap;
  monthlyFinancials?: MonthlyFinancialMap;
}

export interface CompResult {
  z: string; // Departament camion
  at: string; // Departament sofer
  W: number | null; // CONSUM GOL VOLVO
  name: string; // NUME SOFER (swap(r.b))
  pl: string; // Normalized plate
  km: number | null; // km gits
  full: number | null; // Consum plin GITS
  emp: number | null; // Consum gol GITS
  lit: number | null; // litri consumati PLIN gits
  ton: number | null; // Tonaj mediu / km (KM-weighted)
  V: number | null; // CONSUM GOL NORMAT
  an: number | null | undefined; // AN FABRICARIE
  dep: string; // Resolved dept
  Rr: number | null; // FRANARI 100/KM
  Sx: number | null; // DIFERENTA CONDUS PEDALA SI PILOT
  T: number | null; // TONAJ MEDIU VOLVO
  X: number | null; // DIFERENTA CONSUM VOLVO/GITS
  AB: number | null; // DIFERENTA NORMAT/GITS
  sc: number | null; // Scor General
}

export interface ComputedVolvoRow {
  idx: number;
  r: VolvoRawRow;
  c: CompResult;
  AV: number | null; // Scor x KM
  AO: number | null; // Loc Clasament
  AW: number | null; // loc scor ponderat
  cells: (string | number | null | undefined)[]; // All 49 columns A..AW
}

export interface AnalizaDeptRow {
  departament: string;
  rowCount: number;
  truckCount: number;
  driverCount: number;
  tripsCount: number;
  kmGits: number;
  litriGits: number;
  condusVolvoKm: number;
  litriVolvo: number;
  consumPlinVolvo: number;
  consumGolVolvo: number;
  condusPlinGits: number;
  condusGolGits: number;
  tonajMediu: number;
  medieScor: number | null;
}

export interface Analiza2RowItem {
  nrCrt: number;
  numeSofer: string;
  nrCamion: string;
  scorGeneral: number | null;
  consumVolvo: number | null;
  consumGits: number | null;
  consumNormat: number | null;
  anFabricatie: number | null | undefined;
  km: number;
}

export interface Analiza2Pair {
  id: string;
  leftTitle: string;
  leftRows: Analiza2RowItem[];
  rightTitle: string;
  rightRows: Analiza2RowItem[];
}

export interface ValidationIssues {
  missingTrucks: string[];
  incompleteTrucks: string[];
  missingDrivers: string[];
}

export interface UnregisteredDriverSuggestion {
  driverKey: string;
  suggestedDept: string;
  trucks: string[];
  kmVolvo: number;
  kmGits: number;
  sources: ('Volvo' | 'GITS')[];
}

export interface QuickSaveDriverInput {
  driverKey: string;
  department: string;
  newName?: string;
  liquidated?: boolean;
  excluded?: boolean;
}

export type PendingImportTarget = 'gits' | 'volvo' | 'camioane' | 'soferi' | 'multi';

export interface DetectedWorkbookSheets {
  allSheetNames: string[];
  matched: Partial<Record<'gits' | 'volvo' | 'camioane' | 'soferi', string>>;
}

export interface TruckDiffItem {
  key: string;
  kind: 'new' | 'modified';
  incoming: FleetTruckMeta;
  existing?: FleetTruckMeta;
}

export interface DriverDiffItem {
  key: string;
  kind: 'new' | 'modified';
  incomingDept: string;
  existingDept?: string;
  incomingLiquidated?: boolean;
  existingLiquidated?: boolean;
  incomingExcluded?: boolean;
  existingExcluded?: boolean;
}

export interface ImportDiffPreview {
  camioane?: {
    items: TruckDiffItem[];
    unchangedCount: number;
  };
  soferi?: {
    items: DriverDiffItem[];
    unchangedCount: number;
  };
  absentTrucks?: string[];
  absentDrivers?: string[];
}

export interface PendingImportState {
  target: PendingImportTarget;
  file: File;
  detected: DetectedWorkbookSheets;
  selectedTargets: ('gits' | 'volvo' | 'camioane' | 'soferi')[];
  diffPreview?: ImportDiffPreview;
  selectedTruckDiffs: string[];
  selectedDriverDiffs: string[];
  selectedDriverDiffsToLiquidate: string[];
  selectedDriverDiffsToExclude: string[];
  selectedAbsentTrucksToSell: string[];
  selectedAbsentDriversToLiquidate: string[];
  selectedAbsentDriversToExclude: string[];
  overrideMonthKey?: string;
}

export type ColumnFilterValue =
  | { type: 'set'; selected: string[] }
  | { type: 'range'; min?: number; max?: number };

export type ColumnFilterMap = Record<string, ColumnFilterValue>;

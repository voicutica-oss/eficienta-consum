import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  AnalysisSettings,
  AppStorageState,
  DriverDeptChangePrompt,
  DriverDeptChangeResolution,
  FleetTruckMeta,
  GitsRecord,
  MonthlyFinancialMap,
  MonthlyFuelPriceMap,
  NormRulesConfig,
  PendingImportState,
  PendingImportTarget,
  QuickSaveDriverInput,
  SecuritySettings,
  SheetTab,
  TripDeptApplyScope,
} from './types/fleet';
import {
  applyNormRulesToFleet,
  computeAllVolvoRows,
  computeAnaliza2Pairs,
  computeAnalizaSummary,
  computeDriverMonthlyEvolution,
  computeMonthlyConsumptionTrend,
  computeMonthlyTruckBreakdown,
  computeUnregisteredDriverSuggestions,
  computeValidationIssues,
  countDriverTruckTripMismatches,
  DEFAULT_DEPARTMENTS,
  DEFAULT_NORM_RULES,
  deriveNormRulesFromFleet,
  detectDriverTruckDeptChanges,
  isAutoExclusionDept,
  DEFAULT_SECURITY_SETTINGS,
  DEFAULT_SETTINGS,
  filterExcludedSoldTrucks,
  filterGitsRecordsByMonths,
  filterStateByMonth,
  getAllDepartments,
  getAvailableGitsMonths,
  getDemoStorageState,
  getGitsTripSignature,
  getPeriodActiveMonths,
  importWorkbookMulti,
  inspectWorkbookImport,
  loadStorageState,
  norm,
  normalizeDeptName,
  parseGitsDateYmd,
  parseNum,
  plate,
  resolveAutoNormForTruck,
  sanitizeVolvoRecords,
  saveStorageState,
  SECURITY_SETTINGS_KEY,
  SETTINGS_STORAGE_KEY,
  swap,
  syncCustomDepartmentsFromFleet,
} from './utils/fleetEngine';
import {
  appendDashboardStatusTableToDoc,
  appendDriverEvolutionTableToDoc,
  exportAnaliza2ToExcel,
  exportAnaliza2ToPdf,
  exportAnalizaToExcel,
  exportAnalizaToPdf,
  exportBothAnalysesToExcel,
  exportCamioaneToPdf,
  exportGitsToExcel,
  exportGitsToPdf,
  exportSoferiToPdf,
  exportVolvo49ToExcel,
  exportVolvo49ToPdf,
} from './utils/exporters';
import {
  collectPdfBlocks,
  exportDomSectionsToPdf,
  exportSingleElementToPdf,
} from './utils/pdfExport';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { DashboardView } from './components/DashboardView';
import { DriverEvolutionView } from './components/DriverEvolutionView';
import { AnalizaSummaryView } from './components/AnalizaSummaryView';
import { Analiza2RankingsView } from './components/Analiza2RankingsView';
import { CostCalculatorView } from './components/CostCalculatorView';
import { Volvo49View } from './components/Volvo49View';
import { GitsTableView } from './components/GitsTableView';
import { CamioaneView } from './components/CamioaneView';
import { SoferiView } from './components/SoferiView';
import { ImportCenterView } from './components/ImportCenterView';
import { AuthLockModal } from './components/AuthLockModal';
import { SecuritySettingsModal } from './components/SecuritySettingsModal';
import { DriverDeptChangeModal } from './components/DriverDeptChangeModal';
import { AppFooter } from './components/AppFooter';
import { CodeProtectionGuard } from './components/CodeProtectionGuard';
import { STORAGE_KEY } from './utils/fleetEngine';
import {
  AutoBackupMeta,
  clearStateFromIdb,
  getAutoBackupMetaFromIdb,
  hasSubstantialData,
  loadLatestAutoBackupFromIdb,
  loadStateFromIdb,
  saveAutoBackupToIdb,
  saveStateToIdb,
} from './utils/idbStorage';
import {
  getMobileFolderConnected,
  getStoredPcFolderHandle,
  saveRealDataToMobileFolder,
  saveRealDataToPcFolder,
} from './utils/pcFolderSync';
import { pullGoogleSheetToWorkbookFile } from './utils/googleSheetsSync';
import {
  extractSpreadsheetId,
  getSheetsAccessToken,
  googleSheetsSignIn,
  loadSavedGoogleSheetInput,
} from './utils/googleAuth';
import { sanitizeMonthlyFinancials, sanitizeMonthlyFuelPrices } from './utils/fuelPrices';
import { exportEncryptedBackup } from './utils/security';
import { saveTextFile } from './utils/nativeFileSave';

const HIDE_CHARTS_KEY = 'consumflota_hide_charts_v1';
const DISMISSED_DEPT_PROMPTS_KEY = 'consumflota_dismissed_dept_prompts_v1';

function loadDismissedDeptPromptIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_DEPT_PROMPTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveDismissedDeptPromptIds(ids: Set<string>): void {
  try {
    const trimmed = Array.from(ids).slice(-500);
    localStorage.setItem(DISMISSED_DEPT_PROMPTS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function loadAnalysisSettings(): AnalysisSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AnalysisSettings>;
    let chartDepts: Record<string, boolean> | undefined;
    if (parsed.chartDepts && typeof parsed.chartDepts === 'object') {
      const map: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(parsed.chartDepts)) {
        const clean = normalizeDeptName(k);
        if (clean && typeof v === 'boolean') map[clean] = v;
      }
      if (Object.keys(map).length > 0) chartDepts = map;
    }
    return {
      tonnageCoeff:
        typeof parsed.tonnageCoeff === 'number' && !Number.isNaN(parsed.tonnageCoeff)
          ? parsed.tonnageCoeff
          : DEFAULT_SETTINGS.tonnageCoeff,
      overLimitThreshold:
        typeof parsed.overLimitThreshold === 'number' && !Number.isNaN(parsed.overLimitThreshold)
          ? parsed.overLimitThreshold
          : DEFAULT_SETTINGS.overLimitThreshold,
      minKmScor:
        typeof parsed.minKmScor === 'number' && !Number.isNaN(parsed.minKmScor)
          ? parsed.minKmScor
          : DEFAULT_SETTINGS.minKmScor,
      minKmAnaliza2:
        typeof parsed.minKmAnaliza2 === 'number' && !Number.isNaN(parsed.minKmAnaliza2)
          ? parsed.minKmAnaliza2
          : DEFAULT_SETTINGS.minKmAnaliza2,
      comunitateMinDays:
        typeof parsed.comunitateMinDays === 'number' && !Number.isNaN(parsed.comunitateMinDays)
          ? parsed.comunitateMinDays
          : DEFAULT_SETTINGS.comunitateMinDays,
      disableComunitateDurationRule:
        typeof parsed.disableComunitateDurationRule === 'boolean'
          ? parsed.disableComunitateDurationRule
          : DEFAULT_SETTINGS.disableComunitateDurationRule,
      ...(chartDepts ? { chartDepts } : {}),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadSecuritySettings(): SecuritySettings {
  try {
    const raw = localStorage.getItem(SECURITY_SETTINGS_KEY);
    if (!raw) return DEFAULT_SECURITY_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SecuritySettings>;
    return {
      pin:
        typeof parsed.pin === 'string' && parsed.pin.trim().length >= 4
          ? parsed.pin
          : DEFAULT_SECURITY_SETTINGS.pin,
      twoFactorCode:
        typeof parsed.twoFactorCode === 'string' && parsed.twoFactorCode.trim().length >= 4
          ? parsed.twoFactorCode
          : DEFAULT_SECURITY_SETTINGS.twoFactorCode,
      totpSecret:
        typeof parsed.totpSecret === 'string' && parsed.totpSecret.trim().length >= 8
          ? parsed.totpSecret
          : DEFAULT_SECURITY_SETTINGS.totpSecret,
      totpEnabled:
        typeof parsed.totpEnabled === 'boolean'
          ? parsed.totpEnabled
          : DEFAULT_SECURITY_SETTINGS.totpEnabled,
      lockEnabled:
        typeof parsed.lockEnabled === 'boolean'
          ? parsed.lockEnabled
          : DEFAULT_SECURITY_SETTINGS.lockEnabled,
      autoLockMinutes:
        typeof parsed.autoLockMinutes === 'number' && !Number.isNaN(parsed.autoLockMinutes)
          ? parsed.autoLockMinutes
          : DEFAULT_SECURITY_SETTINGS.autoLockMinutes,
      privacyModeActive:
        typeof parsed.privacyModeActive === 'boolean'
          ? parsed.privacyModeActive
          : DEFAULT_SECURITY_SETTINGS.privacyModeActive,
      codeProtectionEnabled:
        typeof parsed.codeProtectionEnabled === 'boolean'
          ? parsed.codeProtectionEnabled
          : DEFAULT_SECURITY_SETTINGS.codeProtectionEnabled ?? true,
      codeProtectionPassword:
        typeof parsed.codeProtectionPassword === 'string' && parsed.codeProtectionPassword.trim()
          ? parsed.codeProtectionPassword
          : DEFAULT_SECURITY_SETTINGS.codeProtectionPassword ?? 'DMY2026!',
    };
  } catch {
    return DEFAULT_SECURITY_SETTINGS;
  }
}

function loadHideCharts(): boolean {
  try {
    return localStorage.getItem(HIDE_CHARTS_KEY) === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const initialLoad = useMemo(() => loadStorageState(), []);
  const initialSecurity = useMemo(() => loadSecuritySettings(), []);

  const [state, setState] = useState<AppStorageState>(initialLoad.state);
  const [settings, setSettings] = useState<AnalysisSettings>(() => loadAnalysisSettings());
  const [security, setSecurity] = useState<SecuritySettings>(initialSecurity);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(!initialSecurity.lockEnabled);
  const [isLocked, setIsLocked] = useState<boolean>(initialSecurity.lockEnabled);
  const [canCancelLockToDemo, setCanCancelLockToDemo] = useState<boolean>(false);
  const [securityModalOpen, setSecurityModalOpen] = useState<boolean>(false);

  const [hideCharts, setHideCharts] = useState<boolean>(() => loadHideCharts());
  const [activeTab, setActiveTab] = useState<SheetTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [analiza2DeptFilter, setAnaliza2DeptFilter] = useState<string>('EXTERN');
  const [analiza2TruckDeptFilter, setAnaliza2TruckDeptFilter] = useState<string>('ALL');
  const [driverEvoTruckDeptFilter, setDriverEvoTruckDeptFilter] = useState<string>('ALL');
  const [selectedMonths, setSelectedMonths] = useState<string[]>(['ALL']);
  const [include2025, setInclude2025] = useState<boolean>(false);
  const [analiza2MinKmOverride, setAnaliza2MinKmOverride] = useState<number | null>(null);

  const isEffectiveDemo = !isAuthenticated || security.privacyModeActive;
  const demoState = useMemo(() => getDemoStorageState(), []);
  const activeState = useMemo(
    () => (isEffectiveDemo ? demoState : state),
    [isEffectiveDemo, demoState, state]
  );
  const calcState = useMemo(
    () => filterExcludedSoldTrucks(activeState),
    [activeState]
  );
  const allDepartments = useMemo(
    () => getAllDepartments(activeState),
    [activeState]
  );
  const deferredSearchQuery = useDeferredValue(searchQuery);

  const [pendingImport, setPendingImport] = useState<PendingImportState | null>(null);
  const [camioaneGoogleSyncing, setCamioaneGoogleSyncing] = useState(false);
  const [driverDeptPrompts, setDriverDeptPrompts] = useState<DriverDeptChangePrompt[]>([]);
  const [dismissedDeptPromptIds, setDismissedDeptPromptIds] = useState<Set<string>>(() =>
    loadDismissedDeptPromptIds()
  );
  const dismissedDeptPromptIdsRef = useRef(dismissedDeptPromptIds);
  dismissedDeptPromptIdsRef.current = dismissedDeptPromptIds;

  const [messages, setMessages] = useState({ g: '', v: '', c: '', s: '' });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [exportingGlobalPdf, setExportingGlobalPdf] = useState(false);
  const [autoBackupMeta, setAutoBackupMeta] = useState<AutoBackupMeta | null>(null);
  const [pcFolderHandle, setPcFolderHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [backupRestoreVersion, setBackupRestoreVersion] = useState(0);

  const mainContentRef = useRef<HTMLDivElement>(null);
  const latestStateRef = useRef<AppStorageState>(state);
  latestStateRef.current = state;
  const pcFolderHandleRef = useRef<FileSystemDirectoryHandle | null>(pcFolderHandle);
  pcFolderHandleRef.current = pcFolderHandle;
  const pinRef = useRef<string>(security.pin);
  pinRef.current = security.pin;
  const dirtySaveRef = useRef(false);

  const navBackStateRef = useRef({
    isLocked,
    securityModalOpen,
    mobileMenuOpen,
    hasPendingImport: Boolean(pendingImport),
    activeTab,
  });
  navBackStateRef.current = {
    isLocked,
    securityModalOpen,
    mobileMenuOpen,
    hasPendingImport: Boolean(pendingImport),
    activeTab,
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listenerPromise = CapacitorApp.addListener('backButton', () => {
      const cur = navBackStateRef.current;
      if (cur.securityModalOpen) {
        setSecurityModalOpen(false);
        return;
      }
      if (cur.hasPendingImport) {
        setPendingImport(null);
        return;
      }
      if (cur.mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      if (!cur.isLocked && cur.activeTab !== 'dashboard') {
        setActiveTab('dashboard');
        return;
      }
      void CapacitorApp.exitApp();
    });
    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, []);

  const persistStateNow = useCallback((snapshot: AppStorageState) => {
    const okLs = saveStorageState(snapshot);
    void saveStateToIdb(snapshot).then((okIdb) => {
      if (!okLs && !okIdb) {
        setMessages((m) => ({ ...m, v: 'Memoria dispozitivului este plină.' }));
      }
    });
    // Also mirror silently to PC Folder if connected with permission
    if (pcFolderHandleRef.current && hasSubstantialData(snapshot)) {
      void saveRealDataToPcFolder(
        pcFolderHandleRef.current,
        snapshot,
        pinRef.current,
        false
      ).catch(() => {
        // Silent if permission needs user gesture later
      });
    }
    // Or mirror silently to mobile folder on Capacitor Android if enabled
    if (Capacitor.isNativePlatform() && getMobileFolderConnected() && hasSubstantialData(snapshot)) {
      void saveRealDataToMobileFolder(snapshot, pinRef.current, false).catch(() => {
        // Ignore if storage permission not granted yet
      });
    }
  }, []);

  // Hydrate from IndexedDB (and auto-backup fallback) on startup if localStorage was empty/cleared or exceeded 5MB
  useEffect(() => {
    let cancelled = false;
    Promise.all([loadStateFromIdb(), loadLatestAutoBackupFromIdb(), getAutoBackupMetaFromIdb(), getStoredPcFolderHandle()])
      .then(([idbState, autoBackupState, meta, storedHandle]) => {
        if (cancelled) return;
        if (meta) setAutoBackupMeta(meta);
        if (storedHandle) setPcFolderHandle(storedHandle);

        const candidate = hasSubstantialData(idbState)
          ? idbState
          : hasSubstantialData(autoBackupState)
            ? autoBackupState
            : null;

        if (candidate) {
          const lsCount =
            initialLoad.state.gits.length +
            initialLoad.state.volvo.length +
            Object.keys(initialLoad.state.fleet).length;
          const idbCount =
            candidate.gits.length +
            candidate.volvo.length +
            Object.keys(candidate.fleet).length;
          if (!hasSubstantialData(initialLoad.state) || idbCount > lsCount) {
            const baseRules =
              Object.keys(candidate.normRules?.rules || {}).length > 0
                ? candidate.normRules
                : initialLoad.state.normRules || DEFAULT_NORM_RULES;
            const syncedRules =
              Object.keys(candidate.fleet || {}).length > 0
                ? deriveNormRulesFromFleet(candidate.fleet, baseRules, 'missing_only').normRules
                : baseRules;
            const syncedCustom = syncCustomDepartmentsFromFleet(
              candidate.fleet || {},
              candidate.customDepartments || []
            );
            const hydrated: AppStorageState = {
              ...candidate,
              volvo: sanitizeVolvoRecords(candidate.volvo || []),
              normRules: syncedRules,
              customDepartments: syncedCustom,
              deptHistory:
                Object.keys(candidate.deptHistory || {}).length > 0
                  ? candidate.deptHistory
                  : initialLoad.state.deptHistory || {},
              monthlyFuelPrices:
                Object.keys(candidate.monthlyFuelPrices || {}).length > 0
                  ? sanitizeMonthlyFuelPrices(candidate.monthlyFuelPrices)
                  : sanitizeMonthlyFuelPrices(initialLoad.state.monthlyFuelPrices),
              monthlyFinancials:
                Object.keys(candidate.monthlyFinancials || {}).length > 0
                  ? sanitizeMonthlyFinancials(candidate.monthlyFinancials)
                  : sanitizeMonthlyFinancials(initialLoad.state.monthlyFinancials),
            };
            setState(hydrated);
            latestStateRef.current = hydrated;
            saveStorageState(hydrated);
            void saveStateToIdb(hydrated);
          }
        } else if (hasSubstantialData(initialLoad.state)) {
          void saveStateToIdb(initialLoad.state);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialLoad.state]);

  // Debounced background localStorage + IndexedDB persistence so add/delete actions are instantaneous
  useEffect(() => {
    if (!dirtySaveRef.current) return;
    const t = setTimeout(() => {
      dirtySaveRef.current = false;
      persistStateNow(latestStateRef.current);
    }, 180);
    return () => clearTimeout(t);
  }, [state, persistStateNow]);

  // Auto-backup real data (never fictional demo data) to IndexedDB every 10 minutes
  useEffect(() => {
    const intervalId = setInterval(() => {
      const real = latestStateRef.current;
      if (!hasSubstantialData(real)) return;
      void saveAutoBackupToIdb(real, 'interval_10m').then((meta) => {
        if (meta) setAutoBackupMeta(meta);
      });
    }, 10 * 60 * 1000);
    return () => clearInterval(intervalId);
  }, []);

  // Auto-backup real data on page close / tab hide / unload (never saves fictional demo data)
  useEffect(() => {
    const flushAndBackup = () => {
      const real = latestStateRef.current;
      if (dirtySaveRef.current) {
        dirtySaveRef.current = false;
        persistStateNow(real);
      }
      if (hasSubstantialData(real)) {
        void saveStateToIdb(real);
        void saveAutoBackupToIdb(real, 'page_unload');
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushAndBackup();
      }
    };
    window.addEventListener('beforeunload', flushAndBackup);
    window.addEventListener('pagehide', flushAndBackup);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      flushAndBackup();
      window.removeEventListener('beforeunload', flushAndBackup);
      window.removeEventListener('pagehide', flushAndBackup);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [persistStateNow]);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3800);
  }, []);

  // Auto-lock on inactivity when authenticated
  useEffect(() => {
    if (!isAuthenticated || isLocked || security.autoLockMinutes <= 0) return;
    let timer: ReturnType<typeof setTimeout>;
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setIsAuthenticated(false);
        setCanCancelLockToDemo(false);
        setSecurityModalOpen(false);
        setIsLocked(true);
        notify('Aplicația a fost blocată automat pentru protejarea datelor.');
      }, security.autoLockMinutes * 60_000);
    };
    resetTimer();
    const events: (keyof WindowEventMap)[] = ['mousemove', 'keydown', 'touchstart', 'click'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [isAuthenticated, isLocked, security.autoLockMinutes, notify]);

  const handleUpdateSettings = useCallback((next: AnalysisSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleToggleDeptInCharts = useCallback(
    (deptName: string, included: boolean) => {
      const clean = normalizeDeptName(deptName);
      if (!clean) return;
      handleUpdateSettings({
        ...settings,
        chartDepts: { ...(settings.chartDepts || {}), [clean]: included },
      });
    },
    [settings, handleUpdateSettings]
  );

  const handleUpdateSecurity = useCallback((next: SecuritySettings) => {
    setSecurity(next);
    try {
      localStorage.setItem(SECURITY_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleToggleHideCharts = useCallback(() => {
    setHideCharts((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_CHARTS_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const updateState = useCallback(
    (updater: (prev: AppStorageState) => AppStorageState) => {
      dirtySaveRef.current = true;
      setState((prev) => updater(prev));
    },
    []
  );

  const guardRealDataMutation = useCallback(() => {
    if (!isEffectiveDemo) return true;
    if (!isAuthenticated) {
      notify('Mod Public (Date Fictive) activ. Autentifică-te în 2 pași pentru a edita datele reale.');
      setCanCancelLockToDemo(true);
      setIsLocked(true);
    } else {
      notify('Dezactivează „Mod Fictiv (Demo)” pentru a modifica sau importa date reale.');
    }
    return false;
  }, [isEffectiveDemo, isAuthenticated, notify]);

  const handleUpdateMonthlyFuelPrices = useCallback(
    (updater: (prev: MonthlyFuelPriceMap) => MonthlyFuelPriceMap) => {
      if (isEffectiveDemo) return;
      updateState((prev) => ({
        ...prev,
        monthlyFuelPrices: sanitizeMonthlyFuelPrices(updater(prev.monthlyFuelPrices || {})),
      }));
    },
    [isEffectiveDemo, updateState]
  );

  const handleUpdateMonthlyFinancials = useCallback(
    (updater: (prev: MonthlyFinancialMap) => MonthlyFinancialMap) => {
      if (isEffectiveDemo) return;
      updateState((prev) => ({
        ...prev,
        monthlyFinancials: sanitizeMonthlyFinancials(updater(prev.monthlyFinancials || {})),
      }));
    },
    [isEffectiveDemo, updateState]
  );

  const handleExportEncryptedBackupNow = useCallback(async () => {
    if (!guardRealDataMutation()) return;
    try {
      const encryptedJson = await exportEncryptedBackup(latestStateRef.current, pinRef.current);
      const filename = `ConsumFlota_Backup_Criptat_${new Date().toISOString().slice(0, 10)}.cfbackup.json`;
      await saveTextFile(encryptedJson, filename, 'application/json;charset=utf-8');
      const fuelCount = Object.keys(latestStateRef.current.monthlyFuelPrices || {}).length;
      notify(
        fuelCount > 0
          ? `Backup criptat exportat (${fuelCount} prețuri lunare Motorină & AdBlue incluse).`
          : 'Backup criptat exportat (.cfbackup.json).'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Eroare la exportul backup-ului.');
    }
  }, [guardRealDataMutation, notify]);

  const availableMonths = useMemo(
    () =>
      getAvailableGitsMonths(calcState.gits, calcState.volvo, {
        state: calcState,
        comunitateMinDays: settings.comunitateMinDays,
        disableComunitateDurationRule: settings.disableComunitateDurationRule,
      }),
    [calcState, settings.comunitateMinDays, settings.disableComunitateDurationRule]
  );
  const activePeriodMonths = useMemo(
    () => getPeriodActiveMonths(availableMonths, selectedMonths, include2025),
    [availableMonths, selectedMonths, include2025]
  );
  const activeMonthCount = Math.max(1, activePeriodMonths.length);
  const isInternAnaliza2 = normalizeDeptName(analiza2DeptFilter) === 'INTERN';
  const autoAnaliza2MinKm = activeMonthCount * (isInternAnaliza2 ? 500 : 10000);
  const effectiveAnaliza2MinKm = analiza2MinKmOverride ?? autoAnaliza2MinKm;

  useEffect(() => {
    setAnaliza2MinKmOverride(null);
  }, [activeMonthCount, isInternAnaliza2]);

  const explicit2025Selected =
    !selectedMonths.includes('ALL') &&
    selectedMonths.some((m) => m.startsWith('2025-'));

  const monthFilteredState = useMemo(
    () =>
      filterStateByMonth(
        calcState,
        selectedMonths,
        include2025,
        settings.comunitateMinDays,
        settings.disableComunitateDurationRule
      ),
    [
      calcState,
      selectedMonths,
      include2025,
      settings.comunitateMinDays,
      settings.disableComunitateDurationRule,
    ]
  );

  const monthlyTrend = useMemo(
    () =>
      computeMonthlyConsumptionTrend(
        filterGitsRecordsByMonths(
          calcState.gits,
          selectedMonths,
          include2025 || explicit2025Selected,
          true,
          {
            state: calcState,
            comunitateMinDays: settings.comunitateMinDays,
            disableComunitateDurationRule: settings.disableComunitateDurationRule,
          }
        ),
        {
          fleet: calcState.fleet,
          dept: calcState.dept,
          deptHistory: calcState.deptHistory,
          tonnageCoeff: settings.tonnageCoeff,
          normRules: calcState.normRules,
          volvo: monthFilteredState.volvo,
          liquidatedDrivers: calcState.liquidatedDrivers,
          excludedDrivers: calcState.excludedDrivers,
          comunitateMinDays: settings.comunitateMinDays,
          disableComunitateDurationRule: settings.disableComunitateDurationRule,
        }
      ),
    [
      calcState,
      selectedMonths,
      include2025,
      explicit2025Selected,
      settings.tonnageCoeff,
      settings.comunitateMinDays,
      settings.disableComunitateDurationRule,
      monthFilteredState.volvo,
    ]
  );
  const driverEvolution = useMemo(
    () =>
      activeTab === 'evolutie_soferi'
        ? computeDriverMonthlyEvolution(
            monthFilteredState,
            settings.comunitateMinDays,
            settings.tonnageCoeff,
            driverEvoTruckDeptFilter,
            settings.disableComunitateDurationRule
          )
        : { months: [], drivers: [] },
    [
      activeTab,
      monthFilteredState,
      settings.comunitateMinDays,
      settings.tonnageCoeff,
      driverEvoTruckDeptFilter,
      settings.disableComunitateDurationRule,
    ]
  );

  const computedVolvo = useMemo(
    () =>
      computeAllVolvoRows(
        monthFilteredState,
        settings.tonnageCoeff,
        settings.minKmScor,
        settings.comunitateMinDays,
        settings.disableComunitateDurationRule
      ),
    [
      monthFilteredState,
      settings.tonnageCoeff,
      settings.minKmScor,
      settings.comunitateMinDays,
      settings.disableComunitateDurationRule,
    ]
  );
  const allVolvoRows = useMemo(
    () =>
      activeTab === 'volvo'
        ? computeAllVolvoRows(
            calcState,
            settings.tonnageCoeff,
            settings.minKmScor,
            settings.comunitateMinDays,
            settings.disableComunitateDurationRule
          )
        : [],
    [
      activeTab,
      calcState,
      settings.tonnageCoeff,
      settings.minKmScor,
      settings.comunitateMinDays,
      settings.disableComunitateDurationRule,
    ]
  );
  const volvoPeriodGits = useMemo(
    () =>
      activeTab === 'volvo'
        ? filterGitsRecordsByMonths(calcState.gits, ['ALL'], include2025, true, {
            state: calcState,
            comunitateMinDays: settings.comunitateMinDays,
            disableComunitateDurationRule: settings.disableComunitateDurationRule,
          })
        : [],
    [
      activeTab,
      calcState,
      include2025,
      settings.comunitateMinDays,
      settings.disableComunitateDurationRule,
    ]
  );
  const analizaRows = useMemo(
    () =>
      computeAnalizaSummary(
        computedVolvo,
        monthFilteredState,
        settings.comunitateMinDays,
        settings.tonnageCoeff,
        settings.disableComunitateDurationRule
      ),
    [
      computedVolvo,
      monthFilteredState,
      settings.comunitateMinDays,
      settings.tonnageCoeff,
      settings.disableComunitateDurationRule,
    ]
  );
  const unregisteredDrivers = useMemo(
    () => computeUnregisteredDriverSuggestions(activeState),
    [activeState]
  );
  const analiza2Pairs = useMemo(
    () =>
      activeTab === 'analiza2'
        ? computeAnaliza2Pairs(
            computedVolvo,
            analiza2DeptFilter,
            effectiveAnaliza2MinKm,
            calcState.liquidatedDrivers,
            calcState.dept,
            calcState.excludedDrivers,
            monthFilteredState,
            settings.comunitateMinDays,
            analiza2TruckDeptFilter,
            settings.tonnageCoeff,
            settings.disableComunitateDurationRule
          )
        : [],
    [
      activeTab,
      computedVolvo,
      analiza2DeptFilter,
      analiza2TruckDeptFilter,
      effectiveAnaliza2MinKm,
      calcState.liquidatedDrivers,
      calcState.dept,
      calcState.excludedDrivers,
      monthFilteredState,
      settings.comunitateMinDays,
      settings.tonnageCoeff,
      settings.disableComunitateDurationRule,
    ]
  );
  const handleExportBoth = useCallback(() => {
    const pairs =
      analiza2Pairs.length > 0
        ? analiza2Pairs
        : computeAnaliza2Pairs(
            computedVolvo,
            analiza2DeptFilter,
            effectiveAnaliza2MinKm,
            calcState.liquidatedDrivers,
            calcState.dept,
            calcState.excludedDrivers,
            monthFilteredState,
            settings.comunitateMinDays,
            analiza2TruckDeptFilter,
            settings.tonnageCoeff,
            settings.disableComunitateDurationRule
          );
    exportBothAnalysesToExcel(analizaRows, pairs);
  }, [
    analiza2Pairs,
    analizaRows,
    computedVolvo,
    analiza2DeptFilter,
    analiza2TruckDeptFilter,
    effectiveAnaliza2MinKm,
    calcState.liquidatedDrivers,
    calcState.dept,
    calcState.excludedDrivers,
    monthFilteredState,
    settings.comunitateMinDays,
    settings.tonnageCoeff,
    settings.disableComunitateDurationRule,
  ]);

  const handleExportCurrentPdf = useCallback(async () => {
    if (exportingGlobalPdf) return;
    setExportingGlobalPdf(true);
    try {
      const container = mainContentRef.current;
      const dateStr = new Date().toISOString().slice(0, 10);
      const liq = activeState.liquidatedDrivers || {};
      const periodSubtitle =
        selectedMonths.includes('ALL') || selectedMonths.length === 0
          ? include2025
            ? 'Tot anul (+ 2025)'
            : 'Tot anul (fără 2025)'
          : selectedMonths.join(', ');

      if (activeTab === 'dashboard') {
        if (!container) return;
        const blocks = collectPdfBlocks(container);
        const activeRows = computedVolvo.filter((row) => !liq[norm(row.c.name)]);
        await exportDomSectionsToPdf({
          blocks,
          title: 'Dashboard Flota — KPI, Grafice & Raport Anual',
          subtitle: `Perioada: ${periodSubtitle} · Comunitate > ${settings.comunitateMinDays} zile`,
          filename: `Dashboard_Flota_${dateStr}.pdf`,
          afterBlocks: (doc) => {
            appendDashboardStatusTableToDoc(
              doc,
              null,
              activeRows,
              settings.overLimitThreshold
            );
          },
        });
      } else if (activeTab === 'evolutie_soferi') {
        if (!container) return;
        const blocks = collectPdfBlocks(container);
        const activeEvDrivers = driverEvolution.drivers.filter((d) => !d.isLiquidated);
        await exportDomSectionsToPdf({
          blocks,
          title: 'Evolutie Soferi pe Luni — Grafice & Tabel',
          subtitle: `${activeEvDrivers.length} soferi activi · ${driverEvolution.months.length} luni`,
          filename: `Evolutie_Soferi_${dateStr}.pdf`,
          afterBlocks: (doc) => {
            appendDriverEvolutionTableToDoc(
              doc,
              null,
              activeEvDrivers,
              driverEvolution.months,
              'ALL'
            );
          },
        });
      } else if (activeTab === 'analiza') {
        const chartsEl = container?.querySelector<HTMLElement>('[data-analiza-charts]') ?? null;
        await exportAnalizaToPdf(analizaRows, computedVolvo, chartsEl);
      } else if (activeTab === 'analiza2') {
        const chartsEl = container?.querySelector<HTMLElement>('[data-analiza2-charts]') ?? null;
        await exportAnaliza2ToPdf(analiza2Pairs, analiza2DeptFilter, chartsEl);
      } else if (activeTab === 'costuri') {
        if (!container) return;
        const blocks = collectPdfBlocks(container);
        await exportDomSectionsToPdf({
          blocks,
          title: 'Calculator Costuri & Tarif Minim / KM — Flotă',
          subtitle: `Perioada de referință: ${periodSubtitle}`,
          filename: `Calculator_Costuri_Flota_${dateStr}.pdf`,
        });
      } else if (activeTab === 'volvo') {
        const monthlyRows = computeMonthlyTruckBreakdown(
          {
            gits: monthFilteredState.gits,
            volvo: [],
            fleet: activeState.fleet,
            dept: activeState.dept,
            deptHistory: activeState.deptHistory,
          },
          settings.comunitateMinDays,
          settings.disableComunitateDurationRule
        );
        exportVolvo49ToPdf(computedVolvo, monthlyRows, allDepartments);
      } else if (activeTab === 'gits') {
        exportGitsToPdf(activeState.gits);
      } else if (activeTab === 'camioane') {
        const plates = Object.keys(activeState.fleet).sort();
        exportCamioaneToPdf(activeState.fleet, plates, 'Toate');
      } else if (activeTab === 'soferi') {
        const activeList = Object.keys(activeState.dept)
          .filter((k) => !liq[k])
          .sort();
        exportSoferiToPdf(
          activeList,
          activeState.dept,
          liq,
          activeState.excludedDrivers || {},
          'Șoferi activi'
        );
      } else if (container) {
        await exportSingleElementToPdf({
          element: container,
          title: 'ConsumFlota — Export Pagina Curenta',
          filename: `ConsumFlota_${activeTab}_${dateStr}.pdf`,
        });
      }
      notify('Fișierul PDF a fost generat.');
    } catch {
      notify('Eroare la generarea PDF-ului.');
    } finally {
      setExportingGlobalPdf(false);
    }
  }, [
    exportingGlobalPdf,
    activeTab,
    activeState,
    calcState.gits,
    computedVolvo,
    selectedMonths,
    include2025,
    settings,
    driverEvolution,
    analizaRows,
    analiza2Pairs,
    analiza2DeptFilter,
    allDepartments,
    notify,
  ]);
  const issues = useMemo(() => computeValidationIssues(activeState), [activeState]);

  const {
    totalTrucksCount,
    activeTrucksCount,
    totalDriversCount,
    activeDriversCount,
  } = useMemo(() => {
    const truckSet = new Set<string>(Object.keys(activeState.fleet));
    for (const g of activeState.gits) {
      const p = plate(g.a);
      if (p) truckSet.add(p);
    }
    for (const r of activeState.volvo) {
      const p = plate(r.c);
      if (p) truckSet.add(p);
    }
    let activeTrucks = 0;
    for (const p of truckSet) {
      const meta = activeState.fleet[p];
      if (!meta?.vanduta && !meta?.exclusDinCalcul && !isAutoExclusionDept(meta?.d)) {
        activeTrucks++;
      }
    }

    const liq = activeState.liquidatedDrivers || {};
    const excl = activeState.excludedDrivers || {};
    const driverSet = new Set<string>([
      ...Object.keys(activeState.dept),
      ...Object.keys(liq),
      ...Object.keys(excl),
    ]);
    let activeDrivers = 0;
    for (const k of driverSet) {
      if (!k) continue;
      if (!liq[k] && !excl[k] && !isAutoExclusionDept(activeState.dept[k])) {
        activeDrivers++;
      }
    }
    return {
      totalTrucksCount: truckSet.size,
      activeTrucksCount: activeTrucks,
      totalDriversCount: driverSet.size,
      activeDriversCount: activeDrivers,
    };
  }, [
    activeState.fleet,
    activeState.gits,
    activeState.volvo,
    activeState.dept,
    activeState.liquidatedDrivers,
    activeState.excludedDrivers,
  ]);

  const warningBanner = useMemo(() => {
    const parts: string[] = [];
    if (issues.missingTrucks.length > 0) {
      const sample = issues.missingTrucks.slice(0, 6).join(', ');
      parts.push(
        `camioane negăsite în CAMIOANE: ${issues.missingTrucks.length} (${sample}${
          issues.missingTrucks.length > 6 ? '…' : ''
        })`
      );
    }
    if (issues.incompleteTrucks.length > 0) {
      parts.push(`camioane cu date incomplete: ${issues.incompleteTrucks.length}`);
    }
    if (issues.missingDrivers.length > 0) {
      const sample = issues.missingDrivers.slice(0, 4).join(', ');
      parts.push(
        `șoferi negăsiți în SOFERI: ${issues.missingDrivers.length} (${sample}${
          issues.missingDrivers.length > 4 ? '…' : ''
        })`
      );
    }
    const targetTab: SheetTab =
      issues.missingTrucks.length > 0 || issues.incompleteTrucks.length > 0
        ? 'camioane'
        : 'soferi';
    return { text: parts.join(' · '), targetTab };
  }, [issues]);

  const mismatchTripsCount = useMemo(
    () => countDriverTruckTripMismatches(activeState),
    [activeState]
  );

  const handleQueueImport = async (
    target: PendingImportTarget,
    file: File,
    optionsOrMonth?: { onlyTarget?: boolean; overrideMonthKey?: string } | string
  ) => {
    if (!guardRealDataMutation()) return;
    const options =
      typeof optionsOrMonth === 'string'
        ? { overrideMonthKey: optionsOrMonth }
        : optionsOrMonth;
    try {
      const inspected = await inspectWorkbookImport(file, state, target);
      const {
        detected,
        diffPreview,
        defaultSelectedTruckDiffs,
        defaultSelectedDriverDiffs,
        defaultSelectedDriverDiffsToLiquidate,
        defaultSelectedDriverDiffsToExclude,
      } = inspected;
      const matchedKeys = (['gits', 'volvo', 'camioane', 'soferi'] as const).filter((k) =>
        Boolean(detected.matched[k])
      );
      let selectedTargets: ('gits' | 'volvo' | 'camioane' | 'soferi')[];
      if (options?.onlyTarget && target !== 'multi') {
        selectedTargets = [target];
      } else if (target === 'multi') {
        selectedTargets = matchedKeys;
      } else if (matchedKeys.length > 1 && matchedKeys.includes(target)) {
        selectedTargets = matchedKeys;
      } else {
        selectedTargets = [target];
      }
      setPendingImport({
        target,
        file,
        detected,
        selectedTargets,
        diffPreview,
        selectedTruckDiffs: defaultSelectedTruckDiffs,
        selectedDriverDiffs: defaultSelectedDriverDiffs,
        selectedDriverDiffsToLiquidate: defaultSelectedDriverDiffsToLiquidate,
        selectedDriverDiffsToExclude: defaultSelectedDriverDiffsToExclude,
        selectedAbsentTrucksToSell: [],
        selectedAbsentDriversToLiquidate: [],
        selectedAbsentDriversToExclude: [],
        overrideMonthKey: options?.overrideMonthKey || inspected.detectedMonthKey,
      });
    } catch {
      notify('Fișierul nu a putut fi citit.');
    }
  };

  const handlePullCamioaneFromGoogleSheet = async () => {
    if (!guardRealDataMutation()) return;
    if (camioaneGoogleSyncing) return;
    const sheetInput = loadSavedGoogleSheetInput();
    if (!extractSpreadsheetId(sheetInput)) {
      notify('Configurează link-ul Google Sheet în tabul Import.');
      return;
    }
    try {
      setCamioaneGoogleSyncing(true);
      let token = await getSheetsAccessToken();
      if (!token) {
        const res = await googleSheetsSignIn();
        token = res.accessToken;
      }
      if (!token) {
        notify('Autentificarea Google Sheets a fost anulată.');
        return;
      }
      const { file, inspection } = await pullGoogleSheetToWorkbookFile(sheetInput, {
        roles: ['camioane'],
      });
      await handleQueueImport('camioane', file, { onlyTarget: true });
      notify(`Foaia CAMIOANE din Google Sheet „${inspection.title}” este gata de import.`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Nu s-a putut descărca foaia CAMIOANE din Google Sheet.';
      notify(msg);
    } finally {
      setCamioaneGoogleSyncing(false);
    }
  };

  const handleTogglePendingTarget = (
    key: 'gits' | 'volvo' | 'camioane' | 'soferi'
  ) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedTargets.includes(key);
      const next = exists
        ? prev.selectedTargets.filter((k) => k !== key)
        : [...prev.selectedTargets, key];
      return { ...prev, selectedTargets: next };
    });
  };

  const handleToggleTruckDiff = (plateKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedTruckDiffs.includes(plateKey);
      return {
        ...prev,
        selectedTruckDiffs: exists
          ? prev.selectedTruckDiffs.filter((k) => k !== plateKey)
          : [...prev.selectedTruckDiffs, plateKey],
      };
    });
  };

  const handleToggleDriverDiff = (driverKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedDriverDiffs.includes(driverKey);
      return {
        ...prev,
        selectedDriverDiffs: exists
          ? prev.selectedDriverDiffs.filter((k) => k !== driverKey)
          : [...prev.selectedDriverDiffs, driverKey],
      };
    });
  };

  const handleToggleDriverDiffLiquidate = (driverKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedDriverDiffsToLiquidate.includes(driverKey);
      return {
        ...prev,
        selectedDriverDiffsToLiquidate: exists
          ? prev.selectedDriverDiffsToLiquidate.filter((k) => k !== driverKey)
          : [...prev.selectedDriverDiffsToLiquidate, driverKey],
      };
    });
  };

  const handleToggleDriverDiffExclude = (driverKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedDriverDiffsToExclude.includes(driverKey);
      return {
        ...prev,
        selectedDriverDiffsToExclude: exists
          ? prev.selectedDriverDiffsToExclude.filter((k) => k !== driverKey)
          : [...prev.selectedDriverDiffsToExclude, driverKey],
      };
    });
  };

  const handleToggleAbsentTruck = (plateKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedAbsentTrucksToSell.includes(plateKey);
      return {
        ...prev,
        selectedAbsentTrucksToSell: exists
          ? prev.selectedAbsentTrucksToSell.filter((k) => k !== plateKey)
          : [...prev.selectedAbsentTrucksToSell, plateKey],
      };
    });
  };

  const handleToggleAbsentDriver = (driverKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedAbsentDriversToLiquidate.includes(driverKey);
      return {
        ...prev,
        selectedAbsentDriversToLiquidate: exists
          ? prev.selectedAbsentDriversToLiquidate.filter((k) => k !== driverKey)
          : [...prev.selectedAbsentDriversToLiquidate, driverKey],
      };
    });
  };

  const handleToggleAbsentDriverExclude = (driverKey: string) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const exists = prev.selectedAbsentDriversToExclude.includes(driverKey);
      return {
        ...prev,
        selectedAbsentDriversToExclude: exists
          ? prev.selectedAbsentDriversToExclude.filter((k) => k !== driverKey)
          : [...prev.selectedAbsentDriversToExclude, driverKey],
      };
    });
  };

  const handleBatchDiffSelect = (
    kind: 'camioane' | 'soferi',
    action: 'all' | 'none' | 'new_only'
  ) => {
    setPendingImport((prev) => {
      if (!prev || !prev.diffPreview) return prev;
      if (kind === 'camioane') {
        const items = prev.diffPreview.camioane?.items ?? [];
        const next =
          action === 'none'
            ? []
            : action === 'new_only'
              ? items.filter((i) => i.kind === 'new').map((i) => i.key)
              : items.map((i) => i.key);
        return { ...prev, selectedTruckDiffs: next };
      }
      const items = prev.diffPreview.soferi?.items ?? [];
      const next =
        action === 'none'
          ? []
          : action === 'new_only'
            ? items.filter((i) => i.kind === 'new').map((i) => i.key)
            : items.map((i) => i.key);
      return { ...prev, selectedDriverDiffs: next };
    });
  };

  const handleConfirmImport = async (mode: 'add' | 'rep') => {
    if (!guardRealDataMutation()) return;
    const pend = pendingImport;
    setPendingImport(null);
    if (!pend || pend.selectedTargets.length === 0) return;

    try {
      const allowFallback = pend.target !== 'multi' && pend.selectedTargets.length === 1;
      const res = await importWorkbookMulti(
        pend.file,
        pend.selectedTargets,
        mode,
        state,
        allowFallback,
        {
          selectedTruckDiffs: new Set(pend.selectedTruckDiffs),
          selectedDriverDiffs: new Set(pend.selectedDriverDiffs),
          selectedDriverDiffsToLiquidate: new Set(pend.selectedDriverDiffsToLiquidate),
          selectedDriverDiffsToExclude: new Set(pend.selectedDriverDiffsToExclude),
          selectedAbsentTrucksToSell: new Set(pend.selectedAbsentTrucksToSell),
          selectedAbsentDriversToLiquidate: new Set(pend.selectedAbsentDriversToLiquidate),
          selectedAbsentDriversToExclude: new Set(pend.selectedAbsentDriversToExclude),
        },
        pend.overrideMonthKey
      );

      dirtySaveRef.current = false;
      latestStateRef.current = res.nextState;
      setState(res.nextState);
      persistStateNow(res.nextState);
      setMessages((m) => ({
        g: res.messages.g ?? m.g,
        v: res.messages.v ?? m.v,
        c: res.messages.c ?? m.c,
        s: res.messages.s ?? m.s,
      }));
      notify(res.errors.length > 0 && !res.summaryToast ? res.errors[0] : res.summaryToast);

      const detectedPrompts = detectDriverTruckDeptChanges(
        res.nextState,
        state,
        dismissedDeptPromptIdsRef.current
      );
      if (detectedPrompts.length > 0) {
        setDriverDeptPrompts(detectedPrompts);
      }
    } catch {
      notify('Fișierul nu a putut fi citit.');
    }
  };

  const handleUndoLastVolvo = () => {
    if (!guardRealDataMutation()) return;
    const maxBatch = Math.max(0, ...state.volvo.map((r) => r.z || 0));
    const prevCount = state.volvo.length;
    const nextVolvo = state.volvo.filter((r) => r.z !== maxBatch);
    const removed = prevCount - nextVolvo.length;
    updateState((prev) => ({ ...prev, volvo: nextVolvo }));
    const msg = `Eliminate ${removed} rânduri din ultimul import Telematică.`;
    setMessages((m) => ({ ...m, v: msg }));
    notify(msg);
  };

  const handleClearAllVolvo = () => {
    if (!guardRealDataMutation()) return;
    updateState((prev) => ({ ...prev, volvo: [] }));
    const msg = 'Datele de Telematică au fost șterse.';
    setMessages((m) => ({ ...m, v: msg }));
    notify(msg);
  };

  const handleUpdateTruck = useCallback(
    (plateKey: string, field: keyof FleetTruckMeta, value: string) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        const curr = { ...(nextFleet[plateKey] || {}) };
        if (field === 'd') {
          const prevDept = curr.d;
          const nextDept = value.trim().toUpperCase();
          curr.d = nextDept;
          if (isAutoExclusionDept(nextDept)) {
            curr.exclusDinCalcul = true;
          } else if (isAutoExclusionDept(prevDept)) {
            delete curr.exclusDinCalcul;
          }
        } else if (field === 'y') curr.y = parseNum(value);
        else if (field === 'n') curr.n = parseNum(value);

        const normRules = prev.normRules || DEFAULT_NORM_RULES;
        if ((field === 'd' || field === 'y') && normRules.autoApply && !curr.vanduta) {
          const autoN = resolveAutoNormForTruck(curr.y, curr.d, normRules, curr.altConsum);
          if (autoN != null) {
            curr.n = autoN;
          }
        }

        nextFleet[plateKey] = curr;
        return { ...prev, fleet: nextFleet };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleToggleTruckAltConsum = useCallback(
    (plateKey: string, altConsum: boolean) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        const curr = { ...(nextFleet[plateKey] || {}) };
        if (altConsum) curr.altConsum = true;
        else delete curr.altConsum;

        const normRules = prev.normRules || DEFAULT_NORM_RULES;
        if (normRules.autoApply && !curr.vanduta) {
          const autoN = resolveAutoNormForTruck(curr.y, curr.d, normRules, altConsum);
          if (autoN != null) {
            curr.n = autoN;
          }
        }

        nextFleet[plateKey] = curr;
        return { ...prev, fleet: nextFleet };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleUpdateNormRules = useCallback(
    (nextRules: NormRulesConfig) => {
      if (!guardRealDataMutation()) return;
      setState((prev) => {
        const nextState: AppStorageState = {
          ...prev,
          normRules: nextRules,
        };
        dirtySaveRef.current = false;
        latestStateRef.current = nextState;
        persistStateNow(nextState);
        return nextState;
      });
    },
    [guardRealDataMutation, persistStateNow]
  );

  const handleSaveNormRulesNow = useCallback(() => {
    if (!guardRealDataMutation()) return;
    dirtySaveRef.current = false;
    persistStateNow(latestStateRef.current);
    notify('Normele automate au fost salvate.');
  }, [guardRealDataMutation, persistStateNow, notify]);

  const handleApplyNormRules = useCallback(
    (mode: 'missing_only' | 'overwrite_matching') => {
      if (!guardRealDataMutation()) return;
      const rulesConfig = state.normRules || DEFAULT_NORM_RULES;
      const res = applyNormRulesToFleet(state.fleet, rulesConfig, mode);
      updateState((prev) => ({
        ...prev,
        normRules: prev.normRules || DEFAULT_NORM_RULES,
        fleet: res.fleet,
      }));
      notify(
        res.updatedCount > 0
          ? `Consum normat actualizat automat pentru ${res.updatedCount} ${
              res.updatedCount === 1 ? 'camion' : 'camioane'
            }.`
          : 'Toate camioanele potrivite au deja consumul normat din reguli.'
      );
    },
    [guardRealDataMutation, state.normRules, state.fleet, updateState, notify]
  );

  const handleSyncNormRulesFromFleet = useCallback(
    (mode: 'missing_only' | 'overwrite_from_fleet') => {
      if (!guardRealDataMutation()) return;
      const cur = latestStateRef.current;
      const res = deriveNormRulesFromFleet(
        cur.fleet,
        cur.normRules || DEFAULT_NORM_RULES,
        mode
      );
      const nextCustom = syncCustomDepartmentsFromFleet(
        cur.fleet,
        cur.customDepartments || []
      );
      updateState((prev) => ({
        ...prev,
        normRules: res.normRules,
        customDepartments: nextCustom,
      }));
      notify(
        res.updatedRulesCount > 0 || res.addedYearsCount > 0
          ? `Norme automate preluate din CAMIOANE: ${res.updatedRulesCount} reguli actualizate.`
          : 'Toate normele disponibile din lista CAMIOANE sunt deja completate.'
      );
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleToggleTruckSold = useCallback(
    (plateKey: string, sold: boolean) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        const curr = { ...(nextFleet[plateKey] || {}) };
        if (sold) {
          curr.vanduta = true;
        } else {
          delete curr.vanduta;
        }
        nextFleet[plateKey] = curr;
        return { ...prev, fleet: nextFleet };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleToggleTruckExcluded = useCallback(
    (plateKey: string, excluded: boolean) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        const curr = { ...(nextFleet[plateKey] || {}) };
        if (excluded) {
          curr.exclusDinCalcul = true;
        } else {
          delete curr.exclusDinCalcul;
        }
        nextFleet[plateKey] = curr;
        return { ...prev, fleet: nextFleet };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleBatchExcludeSold = useCallback(
    (excluded: boolean) => {
      if (!guardRealDataMutation()) return;
      let count = 0;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        for (const [pl, meta] of Object.entries(nextFleet)) {
          if (!meta?.vanduta) continue;
          if (excluded && !meta.exclusDinCalcul) {
            nextFleet[pl] = { ...meta, exclusDinCalcul: true };
            count++;
          } else if (!excluded && meta.exclusDinCalcul) {
            const copy = { ...meta };
            delete copy.exclusDinCalcul;
            nextFleet[pl] = copy;
            count++;
          }
        }
        return { ...prev, fleet: nextFleet };
      });
      notify(
        excluded
          ? `Mașinile vândute (${count}) au fost excluse din calcul.`
          : `Mașinile vândute (${count}) au fost reincluse în calcul.`
      );
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleRenameTruck = useCallback(
    (oldPlate: string, newPlate: string) => {
      if (!guardRealDataMutation()) return;
      if (!newPlate || oldPlate === newPlate) return;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        nextFleet[newPlate] = oldPlate && nextFleet[oldPlate] ? { ...nextFleet[oldPlate] } : {};
        if (oldPlate) delete nextFleet[oldPlate];
        return { ...prev, fleet: nextFleet };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleDeleteTruck = useCallback(
    (plateKey: string) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextFleet = { ...prev.fleet };
        delete nextFleet[plateKey];
        return { ...prev, fleet: nextFleet };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleUpdateDriverDept = useCallback(
    (
      driverKey: string,
      department: string,
      effectiveDate?: string,
      truckUpdate?: { plateKey: string; department: string }
    ) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const cleanDept = department.trim().toUpperCase();
        const prevDept = prev.dept[driverKey] || 'EXTERN';
        const transitions = [...(prev.deptHistory?.[driverKey] || [])];
        const dateStr = effectiveDate || new Date().toISOString().slice(0, 10);
        const existingIdx = transitions.findIndex((t) => t.effectiveDate === dateStr);
        if (existingIdx >= 0) {
          transitions[existingIdx] = { ...transitions[existingIdx], toDept: cleanDept };
        } else {
          transitions.push({
            fromDept: prevDept,
            toDept: cleanDept,
            effectiveDate: dateStr,
          });
        }
        transitions.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));

        const nextExcl = { ...(prev.excludedDrivers || {}) };
        if (isAutoExclusionDept(cleanDept)) {
          nextExcl[driverKey] = true;
        } else if (isAutoExclusionDept(prevDept)) {
          delete nextExcl[driverKey];
        }

        let nextFleet = prev.fleet;
        if (truckUpdate?.plateKey && truckUpdate.department) {
          const cleanTruckDept = truckUpdate.department.trim().toUpperCase();
          nextFleet = { ...prev.fleet };
          const currTruck = { ...(nextFleet[truckUpdate.plateKey] || {}) };
          const prevTruckDept = currTruck.d;
          currTruck.d = cleanTruckDept;
          if (isAutoExclusionDept(cleanTruckDept)) {
            currTruck.exclusDinCalcul = true;
          } else if (isAutoExclusionDept(prevTruckDept)) {
            delete currTruck.exclusDinCalcul;
          }
          const normRules = prev.normRules || DEFAULT_NORM_RULES;
          if (normRules.autoApply && !currTruck.vanduta) {
            const autoN = resolveAutoNormForTruck(
              currTruck.y,
              currTruck.d,
              normRules,
              currTruck.altConsum
            );
            if (autoN != null) {
              currTruck.n = autoN;
            }
          }
          nextFleet[truckUpdate.plateKey] = currTruck;
        }

        return {
          ...prev,
          fleet: nextFleet,
          dept: { ...prev.dept, [driverKey]: cleanDept },
          deptHistory: {
            ...(prev.deptHistory || {}),
            [driverKey]: transitions,
          },
          excludedDrivers: nextExcl,
        };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleDeleteDriverDeptHistory = useCallback(
    (driverKey: string, effectiveDate: string) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const cur = prev.deptHistory?.[driverKey] || [];
        const filtered = cur.filter((t) => t.effectiveDate !== effectiveDate);
        const nextHist = { ...(prev.deptHistory || {}) };
        if (filtered.length > 0) {
          nextHist[driverKey] = filtered;
        } else {
          delete nextHist[driverKey];
        }
        return {
          ...prev,
          deptHistory: nextHist,
        };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const dismissPromptIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setDismissedDeptPromptIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      dismissedDeptPromptIdsRef.current = next;
      saveDismissedDeptPromptIds(next);
      return next;
    });
  }, []);

  const handleConfirmDriverDeptPrompts = useCallback(
    (resolutions: DriverDeptChangeResolution[], allPromptIds: string[]) => {
      dismissPromptIds(allPromptIds);
      setDriverDeptPrompts([]);
      if (resolutions.length === 0) {
        notify('Șoferii și mașinile au rămas separat pe departamentele actuale.');
        return;
      }
      if (!guardRealDataMutation()) return;

      const tripCalcMap = new Map<string, string>();
      for (const r of resolutions) {
        if (r.tripKey && r.targetTripCalcDept) {
          const cleanCalc = normalizeDeptName(r.targetTripCalcDept);
          if (cleanCalc) tripCalcMap.set(r.tripKey, cleanCalc);
        }
      }

      const updatedDrivers = resolutions.filter((r) => Boolean(r.targetDriverDept)).length;
      const updatedTrucks = resolutions.filter((r) => Boolean(r.targetTruckDept)).length;
      const updatedTrips = tripCalcMap.size;

      updateState((prev) => {
        const nextDept = { ...prev.dept };
        const nextHistory = { ...(prev.deptHistory || {}) };
        const nextExcl = { ...(prev.excludedDrivers || {}) };
        const nextFleet = { ...prev.fleet };
        const normRules = prev.normRules || DEFAULT_NORM_RULES;

        for (const item of resolutions) {
          if (item.targetDriverDept) {
            const cleanDept = item.targetDriverDept.trim().toUpperCase();
            const prevDept = nextDept[item.driverKey] || 'EXTERN';
            if (cleanDept !== prevDept || nextDept[item.driverKey] == null) {
              const transitions = [...(nextHistory[item.driverKey] || [])];
              const dateStr = item.effectiveDate || new Date().toISOString().slice(0, 10);
              const existingIdx = transitions.findIndex((t) => t.effectiveDate === dateStr);
              if (existingIdx >= 0) {
                transitions[existingIdx] = { ...transitions[existingIdx], toDept: cleanDept };
              } else {
                transitions.push({
                  fromDept: prevDept,
                  toDept: cleanDept,
                  effectiveDate: dateStr,
                });
              }
              transitions.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
              nextHistory[item.driverKey] = transitions;
              nextDept[item.driverKey] = cleanDept;

              if (isAutoExclusionDept(cleanDept)) {
                nextExcl[item.driverKey] = true;
              } else if (isAutoExclusionDept(prevDept)) {
                delete nextExcl[item.driverKey];
              }
            }
          }

          if (item.targetTruckDept && item.newPlate) {
            const cleanTruckDept = item.targetTruckDept.trim().toUpperCase();
            const currTruck = { ...(nextFleet[item.newPlate] || {}) };
            const prevTruckDept = currTruck.d;
            currTruck.d = cleanTruckDept;
            if (isAutoExclusionDept(cleanTruckDept)) {
              currTruck.exclusDinCalcul = true;
            } else if (isAutoExclusionDept(prevTruckDept)) {
              delete currTruck.exclusDinCalcul;
            }
            if (normRules.autoApply && !currTruck.vanduta) {
              const autoN = resolveAutoNormForTruck(
                currTruck.y,
                currTruck.d,
                normRules,
                currTruck.altConsum
              );
              if (autoN != null) {
                currTruck.n = autoN;
              }
            }
            nextFleet[item.newPlate] = currTruck;
          }
        }

        const nextGits =
          tripCalcMap.size > 0
            ? prev.gits.map((g) => {
                const chosenDept = tripCalcMap.get(getGitsTripSignature(g));
                if (!chosenDept || g.calcDept === chosenDept) return g;
                return { ...g, calcDept: chosenDept };
              })
            : prev.gits;

        return {
          ...prev,
          gits: nextGits,
          fleet: nextFleet,
          dept: nextDept,
          deptHistory: nextHistory,
          excludedDrivers: nextExcl,
        };
      });

      const toastParts: string[] = [];
      if (updatedTrips > 0) {
        toastParts.push(
          `${updatedTrips} ${updatedTrips === 1 ? 'cursă calculată' : 'curse calculate'} cu consumul ales`
        );
      }
      if (updatedDrivers > 0) {
        toastParts.push(
          `${updatedDrivers} ${updatedDrivers === 1 ? 'șofer salvat' : 'șoferi salvați'} în istoric`
        );
      }
      if (updatedTrucks > 0) {
        toastParts.push(
          `${updatedTrucks} ${updatedTrucks === 1 ? 'mașină actualizată' : 'mașini actualizate'}`
        );
      }
      if (toastParts.length > 0) {
        notify(`${toastParts.join(' · ')}.`);
      }
    },
    [dismissPromptIds, guardRealDataMutation, updateState, notify]
  );

  const handleOpenMismatchPrompts = useCallback(() => {
    if (!guardRealDataMutation()) return;
    const detected = detectDriverTruckDeptChanges(
      latestStateRef.current,
      undefined,
      undefined,
      { scanExistingTrips: true }
    );
    if (detected.length > 0) {
      setDriverDeptPrompts(detected);
    } else {
      notify('Nu există curse cu neconcordanță neconfirmată între șofer și camion.');
    }
  }, [guardRealDataMutation, notify]);

  const handleDismissDriverDeptPrompts = useCallback(
    (allPromptIds: string[]) => {
      dismissPromptIds(allPromptIds);
      setDriverDeptPrompts([]);
    },
    [dismissPromptIds]
  );

  const applyQuickSaveDriversToState = useCallback(
    (prev: AppStorageState, items: QuickSaveDriverInput[]) => {
      const renameMap = new Map<string, string>();
      const nextDept = { ...prev.dept };
      const nextLiq = { ...(prev.liquidatedDrivers || {}) };
      const nextExcl = { ...(prev.excludedDrivers || {}) };
      let savedCount = 0;

      for (const item of items) {
        const oldKey = norm(item.driverKey);
        const targetKey = norm(item.newName || item.driverKey);
        const cleanDept = normalizeDeptName(item.department) || 'EXTERN';
        if (!oldKey || !targetKey) continue;
        if (oldKey !== targetKey) {
          renameMap.set(oldKey, targetKey);
          delete nextLiq[oldKey];
          delete nextExcl[oldKey];
        }
        const prevDept = nextDept[targetKey];
        nextDept[targetKey] = cleanDept;
        if (item.liquidated) nextLiq[targetKey] = true;
        if (item.excluded || isAutoExclusionDept(cleanDept)) {
          nextExcl[targetKey] = true;
        } else if (isAutoExclusionDept(prevDept)) {
          delete nextExcl[targetKey];
        }
        savedCount++;
      }

      if (renameMap.size === 0) {
        return {
          nextState: {
            ...prev,
            dept: nextDept,
            liquidatedDrivers: nextLiq,
            excludedDrivers: nextExcl,
          },
          savedCount,
          updatedTripsCount: 0,
        };
      }

      const toVolvoRawName = (normalizedName: string): string => {
        const parts = normalizedName.trim().split(/\s+/).filter(Boolean);
        if (parts.length <= 1) return normalizedName.trim();
        const [firstToken, ...restTokens] = parts;
        return `${restTokens.join(' ')} ${firstToken}`;
      };

      let updatedTripsCount = 0;
      const nextGits = prev.gits.map((g) => {
        const bKey = norm(g.b);
        const cKey = norm(g.c);
        const newB = bKey ? renameMap.get(bKey) : undefined;
        const newC = cKey ? renameMap.get(cKey) : undefined;
        if (!newB && !newC) return g;
        updatedTripsCount++;
        return {
          ...g,
          b: newB || g.b,
          c: newC || g.c,
        };
      });

      let volvoChanged = false;
      const nextVolvo = prev.volvo.map((r) => {
        const vKey = norm(swap(r.b));
        const newV = vKey ? renameMap.get(vKey) : undefined;
        if (!newV) return r;
        volvoChanged = true;
        return {
          ...r,
          b: toVolvoRawName(newV),
        };
      });

      return {
        nextState: {
          ...prev,
          dept: nextDept,
          liquidatedDrivers: nextLiq,
          excludedDrivers: nextExcl,
          gits: updatedTripsCount > 0 ? nextGits : prev.gits,
          volvo: volvoChanged ? nextVolvo : prev.volvo,
        },
        savedCount,
        updatedTripsCount,
      };
    },
    []
  );

  const handleQuickSaveDriver = useCallback(
    (item: QuickSaveDriverInput) => {
      if (!guardRealDataMutation()) return;
      const oldKey = norm(item.driverKey);
      const targetKey = norm(item.newName || item.driverKey);
      const cleanDept = normalizeDeptName(item.department) || 'EXTERN';
      if (!oldKey || !targetKey) return;

      let updatedTripsCount = 0;
      updateState((prev) => {
        const res = applyQuickSaveDriversToState(prev, [
          { ...item, driverKey: oldKey, department: cleanDept },
        ]);
        updatedTripsCount = res.updatedTripsCount;
        return res.nextState;
      });

      const flags = [
        item.liquidated ? 'Lichidat' : '',
        item.excluded ? 'Exclus din calcul' : '',
      ]
        .filter(Boolean)
        .join(', ');
      const metaSuffix = flags ? `${cleanDept}, ${flags}` : cleanDept;

      if (oldKey !== targetKey) {
        notify(
          `„${oldKey}” → „${targetKey}” (${metaSuffix}) salvat în ȘOFERI${
            updatedTripsCount > 0 ? ` și actualizat pe ${updatedTripsCount} curse Foi Parcurs` : ''
          }.`
        );
      } else {
        notify(`Șoferul „${targetKey}” a fost salvat în ȘOFERI (${metaSuffix}).`);
      }
    },
    [guardRealDataMutation, updateState, applyQuickSaveDriversToState, notify]
  );

  const handleQuickSaveAllDrivers = useCallback(
    (items: QuickSaveDriverInput[]) => {
      if (!guardRealDataMutation()) return;
      if (items.length === 0) return;

      let savedCount = 0;
      let updatedTripsCount = 0;
      updateState((prev) => {
        const res = applyQuickSaveDriversToState(prev, items);
        savedCount = res.savedCount;
        updatedTripsCount = res.updatedTripsCount;
        return res.nextState;
      });

      if (savedCount > 0) {
        notify(
          `${savedCount} șoferi salvați în lista ȘOFERI${
            updatedTripsCount > 0 ? ` (${updatedTripsCount} curse Foi Parcurs actualizate)` : ''
          }.`
        );
      }
    },
    [guardRealDataMutation, updateState, applyQuickSaveDriversToState, notify]
  );

  const handleToggleDriverLiquidated = useCallback(
    (driverKey: string, liquidated: boolean) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextLiq = { ...(prev.liquidatedDrivers || {}) };
        if (liquidated) nextLiq[driverKey] = true;
        else delete nextLiq[driverKey];
        return { ...prev, liquidatedDrivers: nextLiq };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleToggleDriverExcluded = useCallback(
    (driverKey: string, excluded: boolean) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextExcl = { ...(prev.excludedDrivers || {}) };
        if (excluded) nextExcl[driverKey] = true;
        else delete nextExcl[driverKey];
        return { ...prev, excludedDrivers: nextExcl };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleBatchExcludeLiquidatedDrivers = useCallback(
    (excluded: boolean) => {
      if (!guardRealDataMutation()) return;
      let count = 0;
      updateState((prev) => {
        const liq = prev.liquidatedDrivers || {};
        const nextExcl = { ...(prev.excludedDrivers || {}) };
        for (const k of Object.keys(liq)) {
          if (!liq[k]) continue;
          if (excluded && !nextExcl[k]) {
            nextExcl[k] = true;
            count++;
          } else if (!excluded && nextExcl[k]) {
            delete nextExcl[k];
            count++;
          }
        }
        return { ...prev, excludedDrivers: nextExcl };
      });
      notify(
        excluded
          ? `Șoferii lichidați (${count}) au fost excluși din calcul.`
          : `Șoferii lichidați (${count}) au fost reincluși în calcul.`
      );
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleRenameDriver = useCallback(
    (oldKey: string, newKey: string) => {
      if (!guardRealDataMutation()) return;
      if (!newKey || oldKey === newKey) return;
      updateState((prev) => {
        const nextDept = { ...prev.dept };
        nextDept[newKey] = oldKey && nextDept[oldKey] != null ? nextDept[oldKey] : '';
        if (oldKey) delete nextDept[oldKey];

        const nextLiq = { ...(prev.liquidatedDrivers || {}) };
        if (oldKey && nextLiq[oldKey]) {
          nextLiq[newKey] = true;
          delete nextLiq[oldKey];
        }

        const nextExcl = { ...(prev.excludedDrivers || {}) };
        if (oldKey && nextExcl[oldKey]) {
          nextExcl[newKey] = true;
          delete nextExcl[oldKey];
        }

        return { ...prev, dept: nextDept, liquidatedDrivers: nextLiq, excludedDrivers: nextExcl };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleDeleteDriver = useCallback(
    (driverKey: string) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => {
        const nextDept = { ...prev.dept };
        delete nextDept[driverKey];
        const nextLiq = { ...(prev.liquidatedDrivers || {}) };
        delete nextLiq[driverKey];
        const nextExcl = { ...(prev.excludedDrivers || {}) };
        delete nextExcl[driverKey];
        return { ...prev, dept: nextDept, liquidatedDrivers: nextLiq, excludedDrivers: nextExcl };
      });
    },
    [guardRealDataMutation, updateState]
  );

  const handleAddDepartment = useCallback(
    (rawName: string) => {
      if (!guardRealDataMutation()) return;
      const clean = normalizeDeptName(rawName);
      if (
        !clean ||
        clean === 'ALT_CONSUM' ||
        clean === 'ALT CONSUM' ||
        isAutoExclusionDept(clean)
      ) {
        notify('Introdu un nume valid de departament.');
        return;
      }
      const existing = getAllDepartments(state);
      if (existing.includes(clean)) {
        notify(`Departamentul „${clean}” există deja.`);
        return;
      }
      updateState((prev) => ({
        ...prev,
        customDepartments: [...(prev.customDepartments || []), clean],
      }));
      notify(`Departamentul „${clean}” a fost adăugat.`);
    },
    [guardRealDataMutation, state, updateState, notify]
  );

  const handleDeleteDepartment = useCallback(
    (rawName: string) => {
      if (!guardRealDataMutation()) return;
      const clean = normalizeDeptName(rawName);
      if (!clean || (DEFAULT_DEPARTMENTS as readonly string[]).includes(clean)) {
        notify('Departamentele implicite nu pot fi șterse.');
        return;
      }

      let reassignedCount = 0;
      updateState((prev) => {
        const nextCustom = (prev.customDepartments || []).filter(
          (d) => normalizeDeptName(d) !== clean
        );

        let fleetChanged = false;
        const nextFleet = { ...prev.fleet };
        for (const [pl, meta] of Object.entries(nextFleet)) {
          if (normalizeDeptName(meta?.d) === clean) {
            nextFleet[pl] = { ...meta, d: 'EXTERN' };
            fleetChanged = true;
            reassignedCount++;
          }
        }

        let deptChanged = false;
        const nextDept = { ...prev.dept };
        for (const [dr, val] of Object.entries(nextDept)) {
          if (normalizeDeptName(val) === clean) {
            nextDept[dr] = 'EXTERN';
            deptChanged = true;
            reassignedCount++;
          }
        }

        let nextNormRules = prev.normRules;
        if (nextNormRules?.rules) {
          const cleanedRules = { ...nextNormRules.rules };
          let changed = false;
          for (const key of Object.keys(cleanedRules)) {
            if (key.endsWith(`|${clean}`)) {
              delete cleanedRules[key];
              changed = true;
            }
          }
          if (changed) {
            nextNormRules = { ...nextNormRules, rules: cleanedRules };
          }
        }

        return {
          ...prev,
          fleet: fleetChanged ? nextFleet : prev.fleet,
          dept: deptChanged ? nextDept : prev.dept,
          customDepartments: nextCustom,
          normRules: nextNormRules,
        };
      });
      if (analiza2DeptFilter === clean) {
        setAnaliza2DeptFilter('EXTERN');
      }
      notify(
        reassignedCount > 0
          ? `Departamentul „${clean}” a fost șters (${reassignedCount} camioane/șoferi mutați în EXTERN).`
          : `Departamentul „${clean}” a fost șters.`
      );
    },
    [guardRealDataMutation, updateState, notify, analiza2DeptFilter]
  );

  const handleAddGitsTrip = useCallback(
    (trip: GitsRecord) => {
      if (!guardRealDataMutation()) return;
      const curState = latestStateRef.current;
      const nextState: AppStorageState = {
        ...curState,
        gits: [trip, ...curState.gits],
      };
      updateState((prev) => ({ ...prev, gits: [trip, ...prev.gits] }));
      notify(`Cursa pentru ${trip.a} a fost adăugată.`);
      const detectedPrompts = detectDriverTruckDeptChanges(
        nextState,
        curState,
        dismissedDeptPromptIdsRef.current
      );
      if (detectedPrompts.length > 0) {
        setDriverDeptPrompts(detectedPrompts);
      }
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleDeleteGitsTrip = useCallback(
    (index: number) => {
      if (!guardRealDataMutation()) return;
      updateState((prev) => ({
        ...prev,
        gits: prev.gits.filter((_, idx) => idx !== index),
      }));
    },
    [guardRealDataMutation, updateState]
  );

  const handleUpdateGitsTripCalcDept = useCallback(
    (indexOrIndices: number | number[], calcDept: string | undefined) => {
      if (!guardRealDataMutation()) return;
      const indexList = Array.isArray(indexOrIndices) ? indexOrIndices : [indexOrIndices];
      if (indexList.length === 0) return;
      const indexSet = new Set(indexList);
      const clean = calcDept ? normalizeDeptName(calcDept) : '';
      updateState((prev) => ({
        ...prev,
        gits: prev.gits.map((row, idx) => {
          if (!indexSet.has(idx)) return row;
          if (!clean) {
            const copy = { ...row };
            delete copy.calcDept;
            return copy;
          }
          return { ...row, calcDept: clean };
        }),
      }));
      const count = indexSet.size;
      notify(
        clean
          ? count === 1
            ? `Consumul normat pentru cursă se va calcula pe departamentul ${clean}.`
            : `Consumul normat pentru ${count} curse se va calcula pe departamentul ${clean}.`
          : count === 1
            ? 'Calculul consumului pentru cursă a revenit la modul automat.'
            : `Calculul consumului pentru ${count} curse a revenit la modul automat.`
      );
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleUpdateGitsTripTara = useCallback(
    (index: number, tara: string | undefined) => {
      if (!guardRealDataMutation()) return;
      const clean = tara !== undefined ? tara.trim() : undefined;
      updateState((prev) => ({
        ...prev,
        gits: prev.gits.map((row, idx) => {
          if (idx !== index) return row;
          if (clean === undefined) {
            const copy = { ...row };
            delete copy.tara;
            return copy;
          }
          return { ...row, tara: clean };
        }),
      }));
      notify(
        clean === ''
          ? 'Țara a fost lăsată goală — cursa va fi calculată la COMUNITATE (împărțită pe luni).'
          : clean
            ? `Țara cursei a fost actualizată: ${clean}.`
            : 'Coloana Țară a fost resetată pentru această cursă.'
      );
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleApplyGitsTripDeptScope = useCallback(
    (
      indexOrIndices: number | number[],
      targetDept: string,
      scope: TripDeptApplyScope,
      effectiveDate?: string
    ) => {
      if (!guardRealDataMutation()) return;
      const cleanDept = normalizeDeptName(targetDept);
      if (!cleanDept) return;

      const rawIndices = Array.isArray(indexOrIndices) ? indexOrIndices : [indexOrIndices];
      const curGits = latestStateRef.current.gits;
      const indexSet = new Set(rawIndices.filter((i) => i >= 0 && i < curGits.length));
      if (indexSet.size === 0) return;

      const platesSet = new Set<string>();
      const driversSet = new Set<string>();
      let firstTrip: GitsRecord | null = null;
      let earliestYmd = '';

      for (const idx of indexSet) {
        const t = curGits[idx];
        if (!t) continue;
        if (!firstTrip) firstTrip = t;
        const pl = plate(t.a);
        if (pl) platesSet.add(pl);
        const dKey = norm(t.b);
        if (dKey) driversSet.add(dKey);
        const ymd = parseGitsDateYmd(t.dp) || parseGitsDateYmd(t.ds) || '';
        if (ymd && (!earliestYmd || ymd < earliestYmd)) {
          earliestYmd = ymd;
        }
      }
      if (!firstTrip) return;

      const dateStr =
        effectiveDate || earliestYmd || new Date().toISOString().slice(0, 10);

      updateState((prev) => {
        const nextGits = prev.gits.map((row, idx) =>
          indexSet.has(idx) ? { ...row, calcDept: cleanDept } : row
        );

        let nextFleet = prev.fleet;
        if ((scope === 'move_truck' || scope === 'move_both') && platesSet.size > 0) {
          nextFleet = { ...prev.fleet };
          const normRules = prev.normRules || DEFAULT_NORM_RULES;
          for (const pl of platesSet) {
            const currTruck = { ...(nextFleet[pl] || {}) };
            const prevTruckDept = currTruck.d;
            currTruck.d = cleanDept;
            if (isAutoExclusionDept(cleanDept)) {
              currTruck.exclusDinCalcul = true;
            } else if (isAutoExclusionDept(prevTruckDept)) {
              delete currTruck.exclusDinCalcul;
            }
            if (normRules.autoApply && !currTruck.vanduta) {
              const autoN = resolveAutoNormForTruck(
                currTruck.y,
                currTruck.d,
                normRules,
                currTruck.altConsum
              );
              if (autoN != null) {
                currTruck.n = autoN;
              }
            }
            nextFleet[pl] = currTruck;
          }
        }

        let nextDept = prev.dept;
        let nextHistory = prev.deptHistory || {};
        let nextExcl = prev.excludedDrivers || {};
        if ((scope === 'move_driver' || scope === 'move_both') && driversSet.size > 0) {
          nextDept = { ...prev.dept };
          nextHistory = { ...nextHistory };
          nextExcl = { ...nextExcl };
          for (const dKey of driversSet) {
            const prevDept = nextDept[dKey] || 'EXTERN';
            nextDept[dKey] = cleanDept;
            if (cleanDept !== prevDept || prev.dept[dKey] == null) {
              const transitions = [...(nextHistory[dKey] || [])];
              const existingIdx = transitions.findIndex((t) => t.effectiveDate === dateStr);
              if (existingIdx >= 0) {
                transitions[existingIdx] = { ...transitions[existingIdx], toDept: cleanDept };
              } else {
                transitions.push({
                  fromDept: prevDept,
                  toDept: cleanDept,
                  effectiveDate: dateStr,
                });
              }
              transitions.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
              nextHistory[dKey] = transitions;
            }
            if (isAutoExclusionDept(cleanDept)) {
              nextExcl[dKey] = true;
            } else if (isAutoExclusionDept(prevDept)) {
              delete nextExcl[dKey];
            }
          }
        }

        return {
          ...prev,
          gits: nextGits,
          fleet: nextFleet,
          dept: nextDept,
          deptHistory: nextHistory,
          excludedDrivers: nextExcl,
        };
      });

      const tripLabel =
        indexSet.size === 1 ? 'această cursă' : `cele ${indexSet.size} curse`;
      const platesLabel = Array.from(platesSet).join(', ') || firstTrip.a;

      if (scope === 'trip_only') {
        notify(`Modificarea pe ${cleanDept} a rămas doar pentru ${tripLabel} (foaie Foi Parcurs).`);
      } else if (scope === 'move_truck') {
        notify(
          `S-au aplicat ${tripLabel} și ${platesSet.size > 1 ? 'camioanele' : 'camionul'} ${platesLabel} pe departamentul ${cleanDept}.`
        );
      } else if (scope === 'move_driver') {
        notify(
          `S-au aplicat ${tripLabel} și șoferul ${firstTrip.b} pe ${cleanDept} (istoric din ${dateStr}).`
        );
      } else {
        notify(
          `S-au aplicat ${tripLabel}, ${platesSet.size > 1 ? 'camioanele' : 'camionul'} (${platesLabel}) și șoferul ${firstTrip.b} pe ${cleanDept}.`
        );
      }
    },
    [guardRealDataMutation, updateState, notify]
  );

  const handleLockApp = useCallback(() => {
    setIsAuthenticated(false);
    setCanCancelLockToDemo(false);
    setSecurityModalOpen(false);
    setPendingImport(null);
    setIsLocked(true);
  }, []);

  const handleTogglePrivacyMode = useCallback(
    (active: boolean) => {
      if (!isAuthenticated) {
        if (!active) {
          setCanCancelLockToDemo(true);
          setIsLocked(true);
        }
        return;
      }
      handleUpdateSecurity({ ...security, privacyModeActive: active });
      notify(
        active
          ? 'Mod Fictiv (Demo) activat — datele reale sunt ascunse.'
          : 'Mod Fictiv dezactivat — se afișează datele reale.'
      );
    },
    [isAuthenticated, security, handleUpdateSecurity, notify]
  );

  const handleOpenSecurityModal = useCallback(() => {
    if (!isAuthenticated) {
      notify('Autentifică-te în 2 pași pentru a deschide setările 2FA și backup-ul.');
      setCanCancelLockToDemo(true);
      setIsLocked(true);
      return;
    }
    setSecurityModalOpen(true);
  }, [isAuthenticated, notify]);

  const handleClearLocalData = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    void clearStateFromIdb();
    dirtySaveRef.current = false;
    const emptyState: AppStorageState = {
      gits: [],
      volvo: [],
      fleet: {},
      dept: {},
      deptHistory: {},
      liquidatedDrivers: {},
      excludedDrivers: {},
      normRules: DEFAULT_NORM_RULES,
      customDepartments: [],
      monthlyFuelPrices: {},
      monthlyFinancials: {},
    };
    latestStateRef.current = emptyState;
    setState(emptyState);
    notify('Datele locale au fost șterse.');
  }, [notify]);

  // Shielded lock screen: never render real fleet/driver data into the DOM while locked
  if (isLocked) {
    return (
      <div className="min-h-screen bg-slate-950 text-white">
        <CodeProtectionGuard security={security} onNotify={notify} />
        <OfflineIndicator />
        <AuthLockModal
          security={security}
          canCancelToDemo={canCancelLockToDemo}
          hasLocalData={hasSubstantialData(state)}
          onUnlock={() => {
            setIsAuthenticated(true);
            setIsLocked(false);
            setCanCancelLockToDemo(false);
            if (security.privacyModeActive) {
              handleUpdateSecurity({ ...security, privacyModeActive: false });
            }
          }}
          onEnterDemoMode={() => {
            setIsAuthenticated(false);
            setIsLocked(false);
            setCanCancelLockToDemo(false);
          }}
          onCancel={() => {
            setIsLocked(false);
            setCanCancelLockToDemo(false);
          }}
        />
        {toastMessage && (
          <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-slate-800 bg-slate-900/95 backdrop-blur-md px-4 py-2.5 text-xs font-medium text-white shadow-xl">
            {toastMessage}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#f3f5f8] text-slate-900">
      <CodeProtectionGuard security={security} onNotify={notify} />
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        gitsCount={activeState.gits.length}
        volvoCount={activeState.volvo.length}
        trucksCount={totalTrucksCount}
        activeTrucksCount={activeTrucksCount}
        driversCount={activeDriversCount}
        totalDriversCount={totalDriversCount}
        issues={issues}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        security={security}
        isAuthenticated={isAuthenticated}
        onTogglePrivacyMode={handleTogglePrivacyMode}
        onOpenSecurityModal={handleOpenSecurityModal}
        onLockApp={isAuthenticated ? handleLockApp : () => {
          setCanCancelLockToDemo(true);
          setIsLocked(true);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineIndicator />

        <TopBar
          activeTab={activeTab}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onGoToImport={() => {
            if (isEffectiveDemo) {
              guardRealDataMutation();
              return;
            }
            setActiveTab('import');
          }}
          onExportWorkbook={handleExportBoth}
          onExportPdf={() => void handleExportCurrentPdf()}
          exportingPdf={exportingGlobalPdf}
        />

        {isEffectiveDemo && (
          <div className="flex flex-wrap w-full items-center justify-between gap-2 border-b border-emerald-200/90 bg-emerald-50/90 backdrop-blur-xs px-4 py-2 text-xs font-semibold text-emerald-950 sm:px-6">
            <span className="flex items-center gap-2 min-w-0">
              <span className="truncate">
                {!isAuthenticated
                  ? 'MOD PUBLIC (DATE FICTIVE): Datele reale sunt blocate și ascunse. Fără cod 2FA sunt vizibile doar date demonstrative.'
                  : 'MOD PROTECȚIE ACTIV: Se afișează date fictive (Demo) pentru prevenirea expunerii accidentale.'}
              </span>
            </span>
            {!isAuthenticated ? (
              <button
                type="button"
                onClick={() => {
                  setCanCancelLockToDemo(true);
                  setIsLocked(true);
                }}
                className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-800 shrink-0"
              >
                Autentifică-te (2FA)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleUpdateSecurity({ ...security, privacyModeActive: false })}
                className="rounded-lg bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-900 shrink-0"
              >
                Dezactivează Mod Fictiv
              </button>
            )}
          </div>
        )}

        {warningBanner.text && (
          <button
            type="button"
            onClick={() => setActiveTab(warningBanner.targetTab)}
            className="flex w-full items-center gap-2 border-b border-amber-200/90 bg-amber-50/90 px-4 py-2 text-left text-xs font-medium text-amber-950 hover:bg-amber-100/80 transition-colors sm:px-6"
          >
            <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
            <span className="truncate">
              Atenție: {warningBanner.text} — apasă pentru completare.
            </span>
          </button>
        )}

        {!isEffectiveDemo && mismatchTripsCount > 0 && (
          <button
            type="button"
            onClick={handleOpenMismatchPrompts}
            className="flex w-full items-center justify-between gap-2 border-b border-amber-200/90 bg-amber-50/75 px-4 py-2 text-left text-xs font-medium text-amber-950 hover:bg-amber-100/80 transition-colors sm:px-6"
          >
            <span className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              <span className="truncate">
                {mismatchTripsCount === 1
                  ? '1 cursă are șofer și camion din departamente diferite — apasă pentru a alege consumul normat (INTERN / EXTERN).'
                  : `${mismatchTripsCount} curse au șofer și camion din departamente diferite — apasă pentru a alege consumul normat (INTERN / EXTERN).`}
              </span>
            </span>
            <span className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              Confirmă consum
            </span>
          </button>
        )}

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div ref={mainContentRef} className="mx-auto max-w-[1440px] space-y-5">
                {activeTab === 'dashboard' && (
                  <DashboardView
                    fullState={calcState}
                    periodState={monthFilteredState}
                    computedVolvo={computedVolvo}
                    analizaRows={analizaRows}
                    gits={monthFilteredState.gits}
                    fleet={activeState.fleet}
                    liquidatedDrivers={activeState.liquidatedDrivers || {}}
                    monthlyTrend={monthlyTrend}
                    availableMonths={availableMonths}
                    selectedMonths={selectedMonths}
                    onChangeMonths={setSelectedMonths}
                    include2025={include2025}
                    onToggleInclude2025={setInclude2025}
                    activeMonthCount={activeMonthCount}
                    settings={settings}
                    onUpdateSettings={handleUpdateSettings}
                    hideCharts={hideCharts}
                    onToggleHideCharts={handleToggleHideCharts}
                    onNavigate={setActiveTab}
                    onExportBoth={handleExportBoth}
                    departments={allDepartments}
                    unregisteredDrivers={unregisteredDrivers}
                    onQuickSaveDriver={handleQuickSaveDriver}
                    onQuickSaveAllDrivers={handleQuickSaveAllDrivers}
                  />
                )}

                {activeTab === 'evolutie_soferi' && (
                  <DriverEvolutionView
                    months={driverEvolution.months}
                    drivers={driverEvolution.drivers}
                    departments={allDepartments}
                    truckDeptFilter={driverEvoTruckDeptFilter}
                    onChangeTruckDeptFilter={setDriverEvoTruckDeptFilter}
                    availableMonths={availableMonths}
                    selectedMonths={selectedMonths}
                    onChangeMonths={setSelectedMonths}
                    include2025={include2025}
                    onToggleInclude2025={setInclude2025}
                    activeMonthCount={activeMonthCount}
                    onGoToImport={() => setActiveTab('import')}
                  />
                )}

                {activeTab === 'analiza' && (
                  <AnalizaSummaryView
                    rows={analizaRows}
                    volvoRows={computedVolvo}
                    fleet={activeState.fleet}
                    dept={activeState.dept}
                    departments={allDepartments}
                    gits={monthFilteredState.gits}
                    fullState={calcState}
                    liquidatedDrivers={activeState.liquidatedDrivers || {}}
                    excludedDrivers={activeState.excludedDrivers || {}}
                    monthlyTrend={monthlyTrend}
                    availableMonths={availableMonths}
                    selectedMonths={selectedMonths}
                    onChangeMonths={setSelectedMonths}
                    include2025={include2025}
                    onToggleInclude2025={setInclude2025}
                    activeMonthCount={activeMonthCount}
                    minKmScor={settings.minKmScor}
                    onChangeMinKmScor={(val) =>
                      handleUpdateSettings({ ...settings, minKmScor: val })
                    }
                    comunitateMinDays={settings.comunitateMinDays}
                    onChangeComunitateMinDays={(val) =>
                      handleUpdateSettings({ ...settings, comunitateMinDays: val })
                    }
                    disableComunitateDurationRule={settings.disableComunitateDurationRule}
                    onChangeDisableComunitateDurationRule={(val) =>
                      handleUpdateSettings({ ...settings, disableComunitateDurationRule: val })
                    }
                    tonnageCoeff={settings.tonnageCoeff}
                    hideCharts={hideCharts}
                    onToggleHideCharts={handleToggleHideCharts}
                    onExportExcel={(filteredRows) =>
                      exportAnalizaToExcel(filteredRows || analizaRows)
                    }
                    onExportPdf={(chartsEl, filteredRows, filteredVolvo) =>
                      exportAnalizaToPdf(
                        filteredRows || analizaRows,
                        filteredVolvo || computedVolvo,
                        chartsEl
                      )
                    }
                    onGoToImport={() => setActiveTab('import')}
                    chartDepts={settings.chartDepts}
                    onToggleDeptInCharts={handleToggleDeptInCharts}
                  />
                )}

                {activeTab === 'analiza2' && (
                  <Analiza2RankingsView
                    pairs={analiza2Pairs}
                    departments={allDepartments}
                    deptFilter={analiza2DeptFilter}
                    onChangeDeptFilter={setAnaliza2DeptFilter}
                    truckDeptFilter={analiza2TruckDeptFilter}
                    onChangeTruckDeptFilter={setAnaliza2TruckDeptFilter}
                    availableMonths={availableMonths}
                    selectedMonths={selectedMonths}
                    onChangeMonths={setSelectedMonths}
                    include2025={include2025}
                    onToggleInclude2025={setInclude2025}
                    activeMonthCount={activeMonthCount}
                    minKmAnaliza2={effectiveAnaliza2MinKm}
                    autoMinKmAnaliza2={autoAnaliza2MinKm}
                    isCustomMinKmAnaliza2={
                      analiza2MinKmOverride !== null &&
                      analiza2MinKmOverride !== autoAnaliza2MinKm
                    }
                    onChangeMinKmAnaliza2={(val) =>
                      setAnaliza2MinKmOverride(Math.max(0, Math.round(val)))
                    }
                    onResetMinKmAnaliza2={() => setAnaliza2MinKmOverride(null)}
                    hideCharts={hideCharts}
                    onToggleHideCharts={handleToggleHideCharts}
                    hasVolvoData={computedVolvo.length > 0}
                    overLimitThreshold={settings.overLimitThreshold}
                    onExportExcel={() => exportAnaliza2ToExcel(analiza2Pairs)}
                    onExportPdf={(chartsEl) =>
                      exportAnaliza2ToPdf(analiza2Pairs, analiza2DeptFilter, chartsEl)
                    }
                    onGoToImport={() => setActiveTab('import')}
                    unregisteredDrivers={unregisteredDrivers}
                    registeredDeptMap={activeState.dept}
                    onQuickSaveDriver={handleQuickSaveDriver}
                    onQuickSaveAllDrivers={handleQuickSaveAllDrivers}
                  />
                )}

                {activeTab === 'costuri' && (
                  <CostCalculatorView
                    analizaRows={analizaRows}
                    monthlyTrend={monthlyTrend}
                    fullState={calcState}
                    tonnageCoeff={settings.tonnageCoeff}
                    comunitateMinDays={settings.comunitateMinDays}
                    disableComunitateDurationRule={Boolean(settings.disableComunitateDurationRule)}
                    liquidatedDrivers={activeState.liquidatedDrivers || {}}
                    excludedDrivers={activeState.excludedDrivers || {}}
                    volvoRows={computedVolvo}
                    availableMonths={availableMonths}
                    selectedMonths={selectedMonths}
                    onChangeMonths={setSelectedMonths}
                    include2025={include2025}
                    onToggleInclude2025={setInclude2025}
                    departments={allDepartments}
                    monthlyFuelPrices={activeState.monthlyFuelPrices || {}}
                    onUpdateMonthlyFuelPrices={handleUpdateMonthlyFuelPrices}
                    monthlyFinancials={activeState.monthlyFinancials || {}}
                    onUpdateMonthlyFinancials={handleUpdateMonthlyFinancials}
                    onExportBackup={handleExportEncryptedBackupNow}
                    isDemoMode={isEffectiveDemo}
                    backupRestoreVersion={backupRestoreVersion}
                  />
                )}

                {activeTab === 'volvo' && (
                  <Volvo49View
                    rows={allVolvoRows}
                    allGits={calcState.gits}
                    periodGits={volvoPeriodGits}
                    fleet={activeState.fleet}
                    dept={activeState.dept}
                    deptHistory={activeState.deptHistory}
                    departments={allDepartments}
                    liquidatedDrivers={activeState.liquidatedDrivers || {}}
                    comunitateMinDays={settings.comunitateMinDays}
                    disableComunitateDurationRule={Boolean(settings.disableComunitateDurationRule)}
                    searchQuery={deferredSearchQuery}
                    onExportExcel={(filtered) => exportVolvo49ToExcel(filtered)}
                    onGoToImport={() => setActiveTab('import')}
                  />
                )}

                {activeTab === 'gits' && (
                  <GitsTableView
                    gits={activeState.gits}
                    resolveState={activeState}
                    departments={allDepartments}
                    comunitateMinDays={settings.comunitateMinDays}
                    mismatchCount={mismatchTripsCount}
                    onOpenMismatchModal={handleOpenMismatchPrompts}
                    onUpdateTripCalcDept={handleUpdateGitsTripCalcDept}
                    onUpdateTripTara={handleUpdateGitsTripTara}
                    onApplyTripDeptScope={handleApplyGitsTripDeptScope}
                    searchQuery={deferredSearchQuery}
                    onAddTrip={handleAddGitsTrip}
                    onDeleteTrip={handleDeleteGitsTrip}
                    onExportExcel={() => exportGitsToExcel(activeState.gits)}
                    onGoToImport={() => setActiveTab('import')}
                  />
                )}

                {activeTab === 'camioane' && (
                  <CamioaneView
                    fleet={activeState.fleet}
                    volvo={activeState.volvo}
                    gits={activeState.gits}
                    statusMessage={messages.c}
                    departments={allDepartments}
                    onAddDepartment={handleAddDepartment}
                    onDeleteDepartment={handleDeleteDepartment}
                    normRules={activeState.normRules || DEFAULT_NORM_RULES}
                    onUpdateNormRules={handleUpdateNormRules}
                    onSaveNormRules={handleSaveNormRulesNow}
                    onSyncNormRulesFromFleet={handleSyncNormRulesFromFleet}
                    onApplyNormRules={handleApplyNormRules}
                    onGoToImport={() => setActiveTab('import')}
                    onImportCamioaneFile={(file) =>
                      void handleQueueImport('camioane', file, { onlyTarget: true })
                    }
                    onPullCamioaneGoogleSheet={handlePullCamioaneFromGoogleSheet}
                    syncingGoogleSheet={camioaneGoogleSyncing}
                    pendingImport={pendingImport}
                    pendingCounts={{
                      gits: state.gits.length,
                      volvo: state.volvo.length,
                      camioane: Object.keys(state.fleet).length,
                      soferi: Object.keys(state.dept).length,
                    }}
                    onTogglePendingTarget={handleTogglePendingTarget}
                    onToggleTruckDiff={handleToggleTruckDiff}
                    onToggleDriverDiff={handleToggleDriverDiff}
                    onToggleDriverDiffLiquidate={handleToggleDriverDiffLiquidate}
                    onToggleDriverDiffExclude={handleToggleDriverDiffExclude}
                    onToggleAbsentTruck={handleToggleAbsentTruck}
                    onToggleAbsentDriver={handleToggleAbsentDriver}
                    onToggleAbsentDriverExclude={handleToggleAbsentDriverExclude}
                    onBatchDiffSelect={handleBatchDiffSelect}
                    onConfirmImport={handleConfirmImport}
                    onCancelImport={() => setPendingImport(null)}
                    onUpdateTruck={handleUpdateTruck}
                    onToggleTruckAltConsum={handleToggleTruckAltConsum}
                    onToggleTruckSold={handleToggleTruckSold}
                    onToggleTruckExcluded={handleToggleTruckExcluded}
                    onBatchExcludeSold={handleBatchExcludeSold}
                    onRenameTruck={handleRenameTruck}
                    onDeleteTruck={handleDeleteTruck}
                    chartDepts={settings.chartDepts}
                    onToggleDeptInCharts={handleToggleDeptInCharts}
                  />
                )}

                {activeTab === 'soferi' && (
                  <SoferiView
                    dept={activeState.dept}
                    deptHistory={activeState.deptHistory || {}}
                    fleet={activeState.fleet}
                    liquidatedDrivers={activeState.liquidatedDrivers || {}}
                    excludedDrivers={activeState.excludedDrivers || {}}
                    volvo={activeState.volvo}
                    gits={activeState.gits}
                    statusMessage={messages.s}
                    departments={allDepartments}
                    onAddDepartment={handleAddDepartment}
                    onDeleteDepartment={handleDeleteDepartment}
                    onGoToImport={() => setActiveTab('import')}
                    onUpdateDriverDept={handleUpdateDriverDept}
                    onDeleteDriverDeptHistory={handleDeleteDriverDeptHistory}
                    onToggleDriverLiquidated={handleToggleDriverLiquidated}
                    onToggleDriverExcluded={handleToggleDriverExcluded}
                    onBatchExcludeLiquidatedDrivers={handleBatchExcludeLiquidatedDrivers}
                    onRenameDriver={handleRenameDriver}
                    onDeleteDriver={handleDeleteDriver}
                    unregisteredDrivers={unregisteredDrivers}
                    onQuickSaveDriver={handleQuickSaveDriver}
                    onQuickSaveAllDrivers={handleQuickSaveAllDrivers}
                    chartDepts={settings.chartDepts}
                    onToggleDeptInCharts={handleToggleDeptInCharts}
                  />
                )}

                {activeTab === 'import' && (
                  isEffectiveDemo ? (
                    <div className="mx-auto max-w-xl rounded-xl border border-emerald-200 bg-white p-6 text-center space-y-3">
                      <h2 className="font-display text-base font-bold text-slate-900">
                        Import &amp; Sincronizare Protejate
                      </h2>
                      <p className="text-xs text-slate-600">
                        {!isAuthenticated
                          ? 'Ești în Mod Public (Date Fictive). Autentifică-te în 2 pași pentru a importa fișiere și a accesa backup-ul local pe PC.'
                          : 'Dezactivează „Mod Fictiv (Demo)” pentru a accesa importul și salvarea datelor reale.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (!isAuthenticated) {
                            setCanCancelLockToDemo(true);
                            setIsLocked(true);
                          } else {
                            handleUpdateSecurity({ ...security, privacyModeActive: false });
                          }
                        }}
                        className="rounded-lg bg-slate-700 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        {!isAuthenticated ? 'Autentifică-te în 2 pași' : 'Revino la Date Reale'}
                      </button>
                    </div>
                  ) : (
                    <ImportCenterView
                      gitsCount={activeState.gits.length}
                      volvoCount={activeState.volvo.length}
                      trucksCount={Object.keys(activeState.fleet).length}
                      driversCount={activeDriversCount}
                      gitsMessage={messages.g}
                      volvoMessage={messages.v}
                      trucksMessage={messages.c}
                      driversMessage={messages.s}
                      pendingImport={pendingImport}
                      onSelectFile={(target, file, overrideMonthKey) => {
                        void handleQueueImport(target, file, { overrideMonthKey });
                      }}
                      onTogglePendingTarget={handleTogglePendingTarget}
                      onToggleTruckDiff={handleToggleTruckDiff}
                      onToggleDriverDiff={handleToggleDriverDiff}
                      onToggleDriverDiffLiquidate={handleToggleDriverDiffLiquidate}
                      onToggleDriverDiffExclude={handleToggleDriverDiffExclude}
                      onToggleAbsentTruck={handleToggleAbsentTruck}
                      onToggleAbsentDriver={handleToggleAbsentDriver}
                      onToggleAbsentDriverExclude={handleToggleAbsentDriverExclude}
                      onBatchDiffSelect={handleBatchDiffSelect}
                      onUpdateOverrideMonthKey={(monthKey) => {
                        setPendingImport((prev) => (prev ? { ...prev, overrideMonthKey: monthKey } : null));
                      }}
                      onConfirmImport={handleConfirmImport}
                      onCancelImport={() => setPendingImport(null)}
                      onUndoLastVolvo={handleUndoLastVolvo}
                      onClearAllVolvo={handleClearAllVolvo}
                      onExportBothAnalize={handleExportBoth}
                      realState={state}
                      pin={security.pin}
                      autoBackupMeta={autoBackupMeta}
                      onRunAutoBackupNow={async () => {
                        const meta = await saveAutoBackupToIdb(latestStateRef.current, 'manual');
                        if (meta) {
                          setAutoBackupMeta(meta);
                          notify('Backup real salvat în IndexedDB.');
                        } else {
                          notify('Nu există date reale de salvat.');
                        }
                      }}
                      onRestoreState={(restored) => {
                        const baseRules =
                          restored.normRules || latestStateRef.current.normRules || DEFAULT_NORM_RULES;
                        const syncedRules =
                          Object.keys(restored.fleet || {}).length > 0
                            ? deriveNormRulesFromFleet(restored.fleet, baseRules, 'missing_only')
                                .normRules
                            : baseRules;
                        const syncedCustom = syncCustomDepartmentsFromFleet(
                          restored.fleet || {},
                          restored.customDepartments || []
                        );
                        const normalized: AppStorageState = {
                          ...restored,
                          volvo: sanitizeVolvoRecords(Array.isArray(restored.volvo) ? restored.volvo : []),
                          normRules: syncedRules,
                          customDepartments: syncedCustom,
                          deptHistory: restored.deptHistory || {},
                          monthlyFuelPrices: sanitizeMonthlyFuelPrices(restored.monthlyFuelPrices),
                          monthlyFinancials: sanitizeMonthlyFinancials(restored.monthlyFinancials),
                        };
                        dirtySaveRef.current = false;
                        latestStateRef.current = normalized;
                        setState(normalized);
                        setBackupRestoreVersion((v) => v + 1);
                        persistStateNow(normalized);
                      }}
                      onQueueImport={(target, file) => {
                        void handleQueueImport(target, file);
                      }}
                      onNotify={notify}
                      pcFolderHandle={pcFolderHandle}
                      onPcFolderHandleChange={setPcFolderHandle}
                    />
                  )
                )}
            <AppFooter />
          </div>
        </main>
      </div>

      <SecuritySettingsModal
        open={securityModalOpen && isAuthenticated && !isLocked}
        security={security}
        realState={state}
        autoBackupMeta={autoBackupMeta}
        onRunAutoBackupNow={async () => {
          const meta = await saveAutoBackupToIdb(latestStateRef.current, 'manual');
          if (meta) {
            setAutoBackupMeta(meta);
            notify('Backup real salvat în IndexedDB.');
          } else {
            notify('Nu există date reale de salvat.');
          }
        }}
        pcFolderHandle={pcFolderHandle}
        onPcFolderHandleChange={setPcFolderHandle}
        onUpdateSecurity={handleUpdateSecurity}
        onRestoreBackupState={(restored) => {
          const baseRules =
            restored.normRules || latestStateRef.current.normRules || DEFAULT_NORM_RULES;
          const syncedRules =
            Object.keys(restored.fleet || {}).length > 0
              ? deriveNormRulesFromFleet(restored.fleet, baseRules, 'missing_only').normRules
              : baseRules;
          const syncedCustom = syncCustomDepartmentsFromFleet(
            restored.fleet || {},
            restored.customDepartments || []
          );
          const normalized: AppStorageState = {
            ...restored,
            volvo: sanitizeVolvoRecords(Array.isArray(restored.volvo) ? restored.volvo : []),
            normRules: syncedRules,
            customDepartments: syncedCustom,
            deptHistory: restored.deptHistory || {},
            monthlyFuelPrices: sanitizeMonthlyFuelPrices(restored.monthlyFuelPrices),
            monthlyFinancials: sanitizeMonthlyFinancials(restored.monthlyFinancials),
          };
          dirtySaveRef.current = false;
          latestStateRef.current = normalized;
          setState(normalized);
          setBackupRestoreVersion((v) => v + 1);
          persistStateNow(normalized);
        }}
        onClearLocalData={handleClearLocalData}
        onLockNow={handleLockApp}
        onClose={() => setSecurityModalOpen(false)}
        onNotify={notify}
      />

      {!isEffectiveDemo && driverDeptPrompts.length > 0 && (
        <DriverDeptChangeModal
          prompts={driverDeptPrompts}
          departments={allDepartments}
          fleet={state.fleet}
          normRules={state.normRules}
          onConfirm={handleConfirmDriverDeptPrompts}
          onDismissAll={handleDismissDriverDeptPrompts}
        />
      )}

      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-slate-800 bg-slate-900/95 backdrop-blur-md px-4 py-2.5 text-xs font-medium text-white shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
}

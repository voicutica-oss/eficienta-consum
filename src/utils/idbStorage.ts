import { AppStorageState } from '../types/fleet';
import { sanitizeMonthlyFinancials, sanitizeMonthlyFuelPrices } from './fuelPrices';

const DB_NAME = 'consumflota_db_v1';
const DB_VERSION = 2;
const STORE_NAME = 'fleet_state';
const AUTO_BACKUP_STORE = 'auto_backups';
const DIR_HANDLE_STORE = 'dir_handles';

const RECORD_KEY = 'primary';
const LATEST_BACKUP_KEY = 'latest_auto_backup';
const LATEST_BACKUP_META_KEY = 'latest_auto_backup_meta';
const PC_DIR_HANDLE_KEY = 'pc_sync_folder';

export type AutoBackupTrigger = 'interval_10m' | 'page_unload' | 'manual';

export interface AutoBackupMeta {
  savedAt: string;
  trigger: AutoBackupTrigger;
  gitsCount: number;
  volvoCount: number;
  trucksCount: number;
  driversCount: number;
  fuelMonthsCount?: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
      if (!db.objectStoreNames.contains(AUTO_BACKUP_STORE)) {
        db.createObjectStore(AUTO_BACKUP_STORE);
      }
      if (!db.objectStoreNames.contains(DIR_HANDLE_STORE)) {
        db.createObjectStore(DIR_HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

function sanitizeLoadedState(val: unknown): AppStorageState | null {
  if (!val || typeof val !== 'object') return null;
  const v = val as Record<string, unknown>;
  return {
    gits: Array.isArray(v.gits) ? v.gits : [],
    volvo: Array.isArray(v.volvo) ? v.volvo : [],
    fleet: v.fleet && typeof v.fleet === 'object' ? (v.fleet as AppStorageState['fleet']) : {},
    dept: v.dept && typeof v.dept === 'object' ? (v.dept as AppStorageState['dept']) : {},
    deptHistory:
      v.deptHistory && typeof v.deptHistory === 'object'
        ? (v.deptHistory as AppStorageState['deptHistory'])
        : {},
    liquidatedDrivers:
      v.liquidatedDrivers && typeof v.liquidatedDrivers === 'object'
        ? (v.liquidatedDrivers as AppStorageState['liquidatedDrivers'])
        : {},
    excludedDrivers:
      v.excludedDrivers && typeof v.excludedDrivers === 'object'
        ? (v.excludedDrivers as AppStorageState['excludedDrivers'])
        : {},
    normRules:
      v.normRules && typeof v.normRules === 'object'
        ? (() => {
            const nr = v.normRules as Record<string, unknown>;
            return {
              years: Array.isArray(nr.years)
                ? nr.years.filter((y): y is number => typeof y === 'number' && Number.isFinite(y))
                : [2027, 2026, 2025, 2024, 2023, 2022, 2021],
              rules:
                nr.rules && typeof nr.rules === 'object'
                  ? (nr.rules as Record<string, number>)
                  : {},
              autoApply: typeof nr.autoApply === 'boolean' ? nr.autoApply : true,
            };
          })()
        : undefined,
    customDepartments: Array.isArray(v.customDepartments)
      ? v.customDepartments.filter((x): x is string => typeof x === 'string')
      : [],
    monthlyFuelPrices: sanitizeMonthlyFuelPrices(v.monthlyFuelPrices),
    monthlyFinancials: sanitizeMonthlyFinancials(v.monthlyFinancials),
  };
}

export function hasSubstantialData(s: AppStorageState | null | undefined): boolean {
  if (!s) return false;
  return (
    (Array.isArray(s.gits) && s.gits.length > 0) ||
    (Array.isArray(s.volvo) && s.volvo.length > 0) ||
    (s.fleet && Object.keys(s.fleet).length > 0) ||
    (s.dept && Object.keys(s.dept).length > 0)
  );
}

export async function loadStateFromIdb(): Promise<AppStorageState | null> {
  try {
    const db = await openDb();
    return await new Promise<AppStorageState | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(RECORD_KEY);
      req.onsuccess = () => resolve(sanitizeLoadedState(req.result));
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveStateToIdb(state: AppStorageState): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(state, RECORD_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function saveAutoBackupToIdb(
  realState: AppStorageState,
  trigger: AutoBackupTrigger
): Promise<AutoBackupMeta | null> {
  if (!hasSubstantialData(realState)) return null;
  try {
    const meta: AutoBackupMeta = {
      savedAt: new Date().toISOString(),
      trigger,
      gitsCount: realState.gits.length,
      volvoCount: realState.volvo.length,
      trucksCount: Object.keys(realState.fleet).length,
      driversCount: Object.keys(realState.dept).length,
      fuelMonthsCount: Object.keys(realState.monthlyFuelPrices || {}).length,
    };
    const db = await openDb();
    return await new Promise<AutoBackupMeta | null>((resolve) => {
      const tx = db.transaction(AUTO_BACKUP_STORE, 'readwrite');
      const store = tx.objectStore(AUTO_BACKUP_STORE);
      store.put(realState, LATEST_BACKUP_KEY);
      store.put(meta, LATEST_BACKUP_META_KEY);
      tx.oncomplete = () => resolve(meta);
      tx.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function loadLatestAutoBackupFromIdb(): Promise<AppStorageState | null> {
  try {
    const db = await openDb();
    return await new Promise<AppStorageState | null>((resolve) => {
      const tx = db.transaction(AUTO_BACKUP_STORE, 'readonly');
      const store = tx.objectStore(AUTO_BACKUP_STORE);
      const req = store.get(LATEST_BACKUP_KEY);
      req.onsuccess = () => resolve(sanitizeLoadedState(req.result));
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function getAutoBackupMetaFromIdb(): Promise<AutoBackupMeta | null> {
  try {
    const db = await openDb();
    return await new Promise<AutoBackupMeta | null>((resolve) => {
      const tx = db.transaction(AUTO_BACKUP_STORE, 'readonly');
      const store = tx.objectStore(AUTO_BACKUP_STORE);
      const req = store.get(LATEST_BACKUP_META_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (val && typeof val === 'object' && typeof val.savedAt === 'string') {
          resolve(val as AutoBackupMeta);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearStateFromIdb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_NAME, AUTO_BACKUP_STORE], 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.objectStore(AUTO_BACKUP_STORE).delete(LATEST_BACKUP_KEY);
      tx.objectStore(AUTO_BACKUP_STORE).delete(LATEST_BACKUP_META_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function savePcDirHandleToIdb(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DIR_HANDLE_STORE, 'readwrite');
      tx.objectStore(DIR_HANDLE_STORE).put(handle, PC_DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function loadPcDirHandleFromIdb(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDb();
    return await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
      const tx = db.transaction(DIR_HANDLE_STORE, 'readonly');
      const req = tx.objectStore(DIR_HANDLE_STORE).get(PC_DIR_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearPcDirHandleFromIdb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(DIR_HANDLE_STORE, 'readwrite');
      tx.objectStore(DIR_HANDLE_STORE).delete(PC_DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

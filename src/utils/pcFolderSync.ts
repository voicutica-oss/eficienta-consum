import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { AppStorageState } from '../types/fleet';
import { exportEncryptedBackup, importEncryptedBackup } from './security';
import {
  clearPcDirHandleFromIdb,
  hasSubstantialData,
  loadPcDirHandleFromIdb,
  savePcDirHandleToIdb,
} from './idbStorage';
import { saveTextFile } from './nativeFileSave';

const SUBFOLDER_NAME = 'ConsumFlota_Date';
const BACKUP_FILE_NAME = 'consumflota_baza_date.cfbackup.json';
const README_FILE_NAME = 'README_CONSUMFLOTA.txt';
const MOBILE_FOLDER_FLAG_KEY = 'consumflota_mobile_folder_connected_v1';

interface DirPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandle>;
}

interface PermissionCapableHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export function isPcFolderApiSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return false;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  return typeof (window as DirPickerWindow).showDirectoryPicker === 'function';
}

export function isNativeMobileFolderSupported(): boolean {
  return Capacitor.isNativePlatform();
}

export function getMobileFolderConnected(): boolean {
  try {
    return localStorage.getItem(MOBILE_FOLDER_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMobileFolderConnected(connected: boolean): void {
  try {
    if (connected) {
      localStorage.setItem(MOBILE_FOLDER_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(MOBILE_FOLDER_FLAG_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function pickAndCreatePcFolder(): Promise<{
  handle: FileSystemDirectoryHandle;
  folderLabel: string;
}> {
  const win = window as DirPickerWindow;
  if (!win.showDirectoryPicker) {
    throw new Error('Browserul curent nu suportă acces direct la foldere (folosește Chrome/Edge pe PC).');
  }
  const parentHandle = await win.showDirectoryPicker({
    id: 'consumflota_pc_sync',
    mode: 'readwrite',
    startIn: 'documents',
  });
  const appDirHandle = await parentHandle.getDirectoryHandle(SUBFOLDER_NAME, { create: true });
  await savePcDirHandleToIdb(appDirHandle);

  // Write brief readme once so user knows how folder is used
  try {
    const readmeHandle = await appDirHandle.getFileHandle(README_FILE_NAME, { create: true });
    const writable = await readmeHandle.createWritable();
    await writable.write(
      `Folder creat automat de aplicația Eficienta Condus.\n` +
        `Fișierul "${BACKUP_FILE_NAME}" conține toate datele tale reale (Foi Parcurs, Telematică, Camioane, Șoferi) criptate AES-256 cu PIN-ul tău.\n` +
        `Nu șterge acest fișier — aplicația îl actualizează automat și îl poate reîncărca instant.\n`
    );
    await writable.close();
  } catch {
    // Non-fatal if readme cannot be written
  }

  return {
    handle: appDirHandle,
    folderLabel: `${parentHandle.name}/${SUBFOLDER_NAME}`,
  };
}

export async function getStoredPcFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  return loadPcDirHandleFromIdb();
}

export async function verifyPcFolderPermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded: boolean
): Promise<boolean> {
  const h = handle as PermissionCapableHandle;
  if (!h.queryPermission) return true;
  const current = await h.queryPermission({ mode: 'readwrite' });
  if (current === 'granted') return true;
  if (requestIfNeeded && h.requestPermission) {
    const res = await h.requestPermission({ mode: 'readwrite' });
    return res === 'granted';
  }
  return false;
}

export async function saveRealDataToPcFolder(
  handle: FileSystemDirectoryHandle,
  realState: AppStorageState,
  pin: string,
  requestPermission = false
): Promise<{ savedAt: string }> {
  if (!hasSubstantialData(realState)) {
    throw new Error('Nu există date reale de salvat în folder.');
  }
  const ok = await verifyPcFolderPermission(handle, requestPermission);
  if (!ok) {
    throw new Error('Permisiunea pentru folder trebuie reconfirmată.');
  }
  const encrypted = await exportEncryptedBackup(realState, pin);
  const fileHandle = await handle.getFileHandle(BACKUP_FILE_NAME, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(encrypted);
  await writable.close();
  return { savedAt: new Date().toISOString() };
}

export async function loadRealDataFromPcFolder(
  handle: FileSystemDirectoryHandle,
  pin: string
): Promise<AppStorageState> {
  const ok = await verifyPcFolderPermission(handle, true);
  if (!ok) {
    throw new Error('Permisiunea de citire pentru folder nu a fost acordată.');
  }
  const fileHandle = await handle.getFileHandle(BACKUP_FILE_NAME, { create: false });
  const file = await fileHandle.getFile();
  const text = await file.text();
  return importEncryptedBackup(text, pin);
}

export async function disconnectPcFolder(): Promise<void> {
  await clearPcDirHandleFromIdb();
}

export async function saveRealDataToMobileFolder(
  realState: AppStorageState,
  pin: string,
  requestPermissions = false
): Promise<{ savedAt: string; locationLabel: string }> {
  if (!hasSubstantialData(realState)) {
    throw new Error('Nu există date reale de salvat pe telefon.');
  }
  const encrypted = await exportEncryptedBackup(realState, pin);
  const relPath = `${SUBFOLDER_NAME}/${BACKUP_FILE_NAME}`;

  if (requestPermissions) {
    try {
      const perm = await Filesystem.checkPermissions();
      if (perm.publicStorage !== 'granted') {
        await Filesystem.requestPermissions();
      }
    } catch {
      // Android 11+ scoped storage may not use legacy publicStorage permission
    }
  }

  let locationLabel = `Documente/${SUBFOLDER_NAME}`;
  let wroteDocuments = false;
  try {
    await Filesystem.writeFile({
      path: relPath,
      data: encrypted,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    wroteDocuments = true;
  } catch {
    // Fallback to internal app Data folder if public Documents is restricted
  }

  // Always keep a copy in Directory.Data as reliable native fallback
  await Filesystem.writeFile({
    path: relPath,
    data: encrypted,
    directory: Directory.Data,
    encoding: Encoding.UTF8,
    recursive: true,
  });

  if (!wroteDocuments) {
    locationLabel = `Telefon/App/${SUBFOLDER_NAME}`;
  }
  setMobileFolderConnected(true);
  return { savedAt: new Date().toISOString(), locationLabel };
}

export async function loadRealDataFromMobileFolder(pin: string): Promise<AppStorageState> {
  const relPath = `${SUBFOLDER_NAME}/${BACKUP_FILE_NAME}`;
  for (const dir of [Directory.Documents, Directory.Data]) {
    try {
      const res = await Filesystem.readFile({
        path: relPath,
        directory: dir,
        encoding: Encoding.UTF8,
      });
      const text = typeof res.data === 'string' ? res.data : await res.data.text();
      return await importEncryptedBackup(text, pin);
    } catch {
      // Try next directory
    }
  }
  throw new Error(`Nu s-a găsit fișierul „${BACKUP_FILE_NAME}” în folderul ${SUBFOLDER_NAME}.`);
}

export async function exportBackupToAnyPhoneFolder(
  realState: AppStorageState,
  pin: string
): Promise<void> {
  if (!hasSubstantialData(realState)) {
    throw new Error('Nu există date reale de salvat.');
  }
  const encrypted = await exportEncryptedBackup(realState, pin);
  await saveTextFile(encrypted, BACKUP_FILE_NAME, 'application/json;charset=utf-8');
}


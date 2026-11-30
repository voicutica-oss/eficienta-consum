import { AppStorageState } from '../types/fleet';
import { exportEncryptedBackup, importEncryptedBackup } from './security';
import {
  clearPcDirHandleFromIdb,
  hasSubstantialData,
  loadPcDirHandleFromIdb,
  savePcDirHandleToIdb,
} from './idbStorage';

const SUBFOLDER_NAME = 'ConsumFlota_Date';
const BACKUP_FILE_NAME = 'consumflota_baza_date.cfbackup.json';
const README_FILE_NAME = 'README_CONSUMFLOTA.txt';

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
  return typeof window !== 'undefined' && typeof (window as DirPickerWindow).showDirectoryPicker === 'function';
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
      `Folder creat automat de aplicația ConsumFlota.\n` +
        `Fișierul "${BACKUP_FILE_NAME}" conține toate datele tale reale (GITS, Volvo, Camioane, Șoferi) criptate AES-256 cu PIN-ul tău.\n` +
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
    throw new Error('Nu există date reale de salvat în folderul PC.');
  }
  const ok = await verifyPcFolderPermission(handle, requestPermission);
  if (!ok) {
    throw new Error('Permisiunea pentru folderul PC trebuie reconfirmată.');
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
    throw new Error('Permisiunea de citire pentru folderul PC nu a fost acordată.');
  }
  const fileHandle = await handle.getFileHandle(BACKUP_FILE_NAME, { create: false });
  const file = await fileHandle.getFile();
  const text = await file.text();
  return importEncryptedBackup(text, pin);
}

export async function disconnectPcFolder(): Promise<void> {
  await clearPcDirHandleFromIdb();
}

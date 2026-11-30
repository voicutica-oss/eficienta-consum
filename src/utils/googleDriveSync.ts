import { Capacitor } from '@capacitor/core';
import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { AppStorageState } from '../types/fleet';
import { hasSubstantialData } from './idbStorage';
import { exportEncryptedBackup, importEncryptedBackup } from './security';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;
const DRIVE_FOLDER_NAME = 'ConsumFlota_Date';
const DRIVE_BACKUP_FILE_NAME = 'consumflota_baza_date.cfbackup.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of DRIVE_SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Strictly in-memory token cache (never stored in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else {
      if (!isSigningIn) {
        cachedAccessToken = null;
      }
      onAuthFailure?.(user);
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  if (Capacitor.isNativePlatform()) {
    throw new Error(
      'Conectarea Google Drive prin fereastră popup este restricționată în Android WebView. Folosește Export/Import Backup Criptat (.cfbackup.json) în APK sau sincronizează din browserul Chrome/Edge (PWA).'
    );
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Nu s-a putut obține permisiunea Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

async function driveFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  if (!cachedAccessToken) {
    throw new Error('Conectează-te cu Google pentru a accesa Google Drive.');
  }
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${cachedAccessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesiunea Google Drive a expirat. Reconectează-te cu Google.');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Eroare Google Drive (${res.status}): ${errText || res.statusText}`);
  }
  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

async function findFolderId(): Promise<string | null> {
  const q = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const data = await driveFetchJson<{ files?: DriveFileMeta[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`
  );
  return data.files?.[0]?.id || null;
}

async function ensureFolderId(): Promise<string> {
  const existing = await findFolderId();
  if (existing) return existing;
  const created = await driveFetchJson<DriveFileMeta>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  return created.id;
}

async function findBackupFileInFolder(folderId: string): Promise<DriveFileMeta | null> {
  const q = encodeURIComponent(
    `name = '${DRIVE_BACKUP_FILE_NAME}' and '${folderId}' in parents and trashed = false`
  );
  const data = await driveFetchJson<{ files?: DriveFileMeta[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc`
  );
  return data.files?.[0] || null;
}

export async function getDriveBackupInfo(): Promise<{
  folderExists: boolean;
  file: DriveFileMeta | null;
}> {
  const folderId = await findFolderId();
  if (!folderId) return { folderExists: false, file: null };
  const file = await findBackupFileInFolder(folderId);
  return { folderExists: true, file };
}

export async function saveRealDataToGoogleDrive(
  realState: AppStorageState,
  pin: string
): Promise<{ fileId: string; modifiedTime: string }> {
  if (!hasSubstantialData(realState)) {
    throw new Error('Nu există date reale de salvat în Google Drive.');
  }
  const encryptedJson = await exportEncryptedBackup(realState, pin);
  const folderId = await ensureFolderId();
  const existing = await findBackupFileInFolder(folderId);

  const metadata = existing
    ? { name: DRIVE_BACKUP_FILE_NAME }
    : { name: DRIVE_BACKUP_FILE_NAME, parents: [folderId] };

  const boundary = `-------consumflota_${Date.now()}`;
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${encryptedJson}\r\n` +
    `--${boundary}--`;

  const url = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=multipart&fields=id,modifiedTime`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';

  const res = await driveFetchJson<{ id: string; modifiedTime?: string }>(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  return {
    fileId: res.id,
    modifiedTime: res.modifiedTime || new Date().toISOString(),
  };
}

export async function loadRealDataFromGoogleDrive(pin: string): Promise<{
  state: AppStorageState;
  modifiedTime?: string;
}> {
  const folderId = await findFolderId();
  if (!folderId) {
    throw new Error(`Folderul "${DRIVE_FOLDER_NAME}" nu există încă în Google Drive.`);
  }
  const file = await findBackupFileInFolder(folderId);
  if (!file) {
    throw new Error(`Nu există niciun backup salvat în "${DRIVE_FOLDER_NAME}".`);
  }
  if (!cachedAccessToken) {
    throw new Error('Conectează-te cu Google pentru a descărca din Google Drive.');
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`,
    {
      headers: { Authorization: `Bearer ${cachedAccessToken}` },
    }
  );
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesiunea Google Drive a expirat. Reconectează-te.');
  }
  if (!res.ok) {
    throw new Error(`Nu s-a putut descărca fișierul din Google Drive (${res.status}).`);
  }
  const rawText = await res.text();
  const state = await importEncryptedBackup(rawText, pin);
  return { state, modifiedTime: file.modifiedTime };
}

export async function deleteDriveBackupFile(): Promise<void> {
  const folderId = await findFolderId();
  if (!folderId) return;
  const file = await findBackupFileInFolder(folderId);
  if (!file) return;
  await driveFetchJson(`https://www.googleapis.com/drive/v3/files/${file.id}`, {
    method: 'DELETE',
  });
}

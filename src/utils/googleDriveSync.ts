import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { AppStorageState } from '../types/fleet';
import { hasSubstantialData } from './idbStorage';
import { exportEncryptedBackup, importEncryptedBackup } from './security';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

const DRIVE_FOLDER_NAME = 'ConsumFlota_Date';
const DRIVE_BACKUP_FILE_NAME = 'consumflota_baza_date.cfbackup.json';
const TARGET_EMAIL_STORAGE_KEY = 'consumflota_drive_target_email_v1';
const LAST_SYNC_META_KEY = 'consumflota_drive_last_meta_v1';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Access token is cached strictly in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface DriveSyncMeta {
  savedAt: string;
  accountEmail: string;
  sharedWithEmail?: string;
  fileName: string;
}

export interface ExistingDriveBackupInfo {
  id: string;
  name: string;
  modifiedTime?: string;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function loadSavedTargetDriveEmail(): string {
  try {
    const stored = localStorage.getItem(TARGET_EMAIL_STORAGE_KEY);
    if (stored !== null) return stored;
    return 'voicutica@gmail.com';
  } catch {
    return 'voicutica@gmail.com';
  }
}

export function saveTargetDriveEmail(email: string): void {
  try {
    const clean = email.trim();
    if (clean) {
      localStorage.setItem(TARGET_EMAIL_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(TARGET_EMAIL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadLastDriveSyncMeta(): DriveSyncMeta | null {
  try {
    const raw = localStorage.getItem(LAST_SYNC_META_KEY);
    return raw ? (JSON.parse(raw) as DriveSyncMeta) : null;
  } catch {
    return null;
  }
}

function saveLastDriveSyncMeta(meta: DriveSyncMeta | null): void {
  try {
    if (meta) {
      localStorage.setItem(LAST_SYNC_META_KEY, JSON.stringify(meta));
    } else {
      localStorage.removeItem(LAST_SYNC_META_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function getAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export function getCurrentDriveUser(): User | null {
  return auth.currentUser;
}

export async function googleDriveSignIn(
  loginHintEmail?: string
): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const provider = new GoogleAuthProvider();
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
    const cleanHint = loginHintEmail?.trim();
    provider.setCustomParameters({
      prompt: 'select_account',
      ...(cleanHint && isValidEmail(cleanHint) ? { login_hint: cleanHint } : {}),
    });

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Nu s-a putut obține permisiunea Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const code = (err as { code?: string; message?: string })?.code || '';
    const msg = (err as { message?: string })?.message || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Autentificarea Google a fost anulată.');
    }
    if (code === 'auth/popup-blocked' || code === 'auth/web-storage-unsupported' || msg.toLowerCase().includes('invalid')) {
      // Fallback redirect method or clear explanatory message for Capacitor native / restrictive WebViews
      try {
        const provider = new GoogleAuthProvider();
        for (const scope of SCOPES) {
          provider.addScope(scope);
        }
        const result = await signInWithPopup(auth, provider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          cachedAccessToken = credential.accessToken;
          return { user: result.user, accessToken: cachedAccessToken };
        }
      } catch {
        // ignore fallback failure
      }
      throw new Error(
        'Pe unele telefoane ferestrele pop-up Google sunt blocate. Folosește butonul „Descarcă Backup Criptat” din Securitate & 2FA sau deschide aplicația în browser.'
      );
    }
    if (msg.toLowerCase().includes('disallowed_useragent') || code === 'auth/operation-not-supported-in-this-environment') {
      throw new Error(
        'Conectarea Google Drive necesită browserul web (Chrome / Safari) pe telefon.'
      );
    }
    throw new Error(msg || 'Nu s-a putut realiza conectarea la Google Drive.');
  } finally {
    isSigningIn = false;
  }
}

export async function googleDriveLogout(): Promise<void> {
  await signOut(auth);
  cachedAccessToken = null;
}

async function driveFetch(url: string, init?: RequestInit): Promise<Response> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('Sesiunea Google Drive nu este activă. Conectează-te din nou cu Google.');
  }
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesiunea Google Drive a expirat. Reconectează-te cu Google.');
  }
  return res;
}

async function findDriveFolderId(): Promise<string | null> {
  const q = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`
  );
  if (!res.ok) {
    throw new Error('Nu s-a putut verifica folderul din Google Drive.');
  }
  const data = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  return data.files?.[0]?.id ?? null;
}

async function findOrCreateDriveFolderId(): Promise<string> {
  const existing = await findDriveFolderId();
  if (existing) return existing;

  const res = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!res.ok) {
    throw new Error('Nu s-a putut crea folderul ConsumFlota_Date în Google Drive.');
  }
  const created = (await res.json()) as { id: string };
  return created.id;
}

export async function checkExistingDriveBackup(): Promise<ExistingDriveBackupInfo | null> {
  const folderId = await findDriveFolderId();
  const qRaw = folderId
    ? `name = '${DRIVE_BACKUP_FILE_NAME}' and '${folderId}' in parents and trashed = false`
    : `name = '${DRIVE_BACKUP_FILE_NAME}' and trashed = false`;
  const q = encodeURIComponent(qRaw);
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&spaces=drive`
  );
  if (!res.ok) {
    throw new Error('Nu s-a putut verifica backup-ul existent din Google Drive.');
  }
  const data = (await res.json()) as { files?: ExistingDriveBackupInfo[] };
  return data.files?.[0] ?? null;
}

async function grantWriterPermission(fileOrFolderId: string, emailAddress: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileOrFolderId)}/permissions?sendNotificationEmail=true`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'writer',
        type: 'user',
        emailAddress: emailAddress.trim(),
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      errText.includes('invalid')
        ? `Adresa de email „${emailAddress}” nu este validă pentru Google Drive.`
        : `Nu s-a putut partaja backup-ul către ${emailAddress}.`
    );
  }
}

export async function saveRealDataToGoogleDrive(
  realState: AppStorageState,
  pin: string,
  targetEmail?: string
): Promise<DriveSyncMeta> {
  if (!hasSubstantialData(realState)) {
    throw new Error('Nu există date reale de salvat în Google Drive.');
  }

  const encryptedContent = await exportEncryptedBackup(realState, pin);
  const folderId = await findOrCreateDriveFolderId();
  const existingFile = await checkExistingDriveBackup();

  const boundary = `consumflota_boundary_${Date.now()}`;
  const metadata = existingFile
    ? { name: DRIVE_BACKUP_FILE_NAME, mimeType: 'application/json' }
    : { name: DRIVE_BACKUP_FILE_NAME, parents: [folderId], mimeType: 'application/json' };

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${encryptedContent}\r\n` +
    `--${boundary}--`;

  const uploadUrl = existingFile
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFile.id)}?uploadType=multipart&fields=id,name,modifiedTime`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime`;

  const res = await driveFetch(uploadUrl, {
    method: existingFile ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    throw new Error('Nu s-a putut încărca backup-ul în Google Drive.');
  }

  const uploaded = (await res.json()) as { id: string; name: string; modifiedTime?: string };
  const connectedEmail = auth.currentUser?.email || '';
  const cleanTarget = targetEmail?.trim() || '';
  let sharedWithEmail: string | undefined;

  if (
    cleanTarget &&
    isValidEmail(cleanTarget) &&
    cleanTarget.toLowerCase() !== connectedEmail.toLowerCase()
  ) {
    await grantWriterPermission(folderId, cleanTarget);
    await grantWriterPermission(uploaded.id, cleanTarget);
    sharedWithEmail = cleanTarget;
  }

  const meta: DriveSyncMeta = {
    savedAt: uploaded.modifiedTime || new Date().toISOString(),
    accountEmail: connectedEmail,
    sharedWithEmail,
    fileName: uploaded.name || DRIVE_BACKUP_FILE_NAME,
  };
  saveLastDriveSyncMeta(meta);
  return meta;
}

export async function loadRealDataFromGoogleDrive(pin: string): Promise<AppStorageState> {
  const existingFile = await checkExistingDriveBackup();
  if (!existingFile) {
    throw new Error(`Nu s-a găsit fișierul „${DRIVE_BACKUP_FILE_NAME}” în Google Drive.`);
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existingFile.id)}?alt=media`
  );
  if (!res.ok) {
    throw new Error('Nu s-a putut descărca backup-ul din Google Drive.');
  }

  const text = await res.text();
  return importEncryptedBackup(text, pin);
}

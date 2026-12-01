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

export const SCOPES = ['https://www.googleapis.com/auth/drive'] as const;

export const DEFAULT_DRIVE_FOLDER_ID = '17cSXVspc_MnDC8ZQplEtQfx1ewQz0lCz';
export const DEFAULT_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${DEFAULT_DRIVE_FOLDER_ID}`;

const DRIVE_FOLDER_NAME = 'ConsumFlota_Date';
export const DRIVE_BACKUP_FILE_NAME = 'consumflota_baza_date.cfbackup.json';
const TARGET_EMAIL_STORAGE_KEY = 'consumflota_drive_target_email_v1';
const TARGET_FOLDER_STORAGE_KEY = 'consumflota_drive_folder_v1';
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
  folderId?: string;
  folderName?: string;
  savedFileNames?: string[];
}

export interface ExistingDriveBackupInfo {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface DriveUploadFileItem {
  name: string;
  blob: Blob;
  mimeType: string;
}

export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (urlMatch?.[1]) return urlMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];

  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function buildDriveFolderUrl(folderIdOrInput: string): string {
  const id = extractDriveFolderId(folderIdOrInput) || DEFAULT_DRIVE_FOLDER_ID;
  return `https://drive.google.com/drive/folders/${id}`;
}

export function loadSavedDriveFolderInput(): string {
  try {
    const stored = localStorage.getItem(TARGET_FOLDER_STORAGE_KEY);
    if (stored !== null && stored.trim().length > 0) return stored;
    return DEFAULT_DRIVE_FOLDER_URL;
  } catch {
    return DEFAULT_DRIVE_FOLDER_URL;
  }
}

export function saveDriveFolderInput(input: string): void {
  try {
    const clean = input.trim();
    if (clean) {
      localStorage.setItem(TARGET_FOLDER_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(TARGET_FOLDER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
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
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/web-storage-unsupported' ||
      msg.toLowerCase().includes('invalid')
    ) {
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
    if (
      msg.toLowerCase().includes('disallowed_useragent') ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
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

export async function verifyDriveFolderAccess(
  folderId: string
): Promise<{ id: string; name: string }> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      folderId
    )}?fields=id,name,mimeType,trashed&supportsAllDrives=true`
  );
  if (res.status === 404 || res.status === 403) {
    const email = auth.currentUser?.email || 'contul curent';
    throw new Error(
      `Folderul Google Drive (${folderId}) nu a fost găsit sau contul ${email} nu are acces de scriere în el.`
    );
  }
  if (!res.ok) {
    throw new Error('Nu s-a putut verifica folderul țintă din Google Drive.');
  }
  const data = (await res.json()) as {
    id: string;
    name: string;
    mimeType?: string;
    trashed?: boolean;
  };
  if (data.trashed) {
    throw new Error('Folderul selectat este în Coșul de gunoi (Trash) în Google Drive.');
  }
  if (data.mimeType !== 'application/vnd.google-apps.folder') {
    throw new Error('Link-ul sau ID-ul introdus nu indică un folder Google Drive valid.');
  }
  return { id: data.id, name: data.name };
}

async function findFallbackDriveFolderId(): Promise<{ id: string; name: string } | null> {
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
  return data.files?.[0] ?? null;
}

async function findOrCreateFallbackDriveFolder(): Promise<{ id: string; name: string }> {
  const existing = await findFallbackDriveFolderId();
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
  return (await res.json()) as { id: string; name: string };
}

export async function resolveTargetDriveFolder(
  folderInput?: string
): Promise<{ id: string; name: string }> {
  const raw = (folderInput ?? loadSavedDriveFolderInput()).trim();
  const explicitId = extractDriveFolderId(raw);
  if (explicitId) {
    return verifyDriveFolderAccess(explicitId);
  }
  return findOrCreateFallbackDriveFolder();
}

async function findFileInDriveFolder(
  fileName: string,
  folderId: string | null
): Promise<ExistingDriveBackupInfo | null> {
  const escaped = fileName.replace(/'/g, "\\'");
  const qRaw = folderId
    ? `name = '${escaped}' and '${folderId}' in parents and trashed = false`
    : `name = '${escaped}' and trashed = false`;
  const q = encodeURIComponent(qRaw);
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&spaces=drive&supportsAllDrives=true&includeItemsFromAllDrives=true`
  );
  if (!res.ok) {
    throw new Error(`Nu s-a putut verifica fișierul „${fileName}” din Google Drive.`);
  }
  const data = (await res.json()) as { files?: ExistingDriveBackupInfo[] };
  return data.files?.[0] ?? null;
}

export async function checkExistingDriveBackup(
  folderInput?: string
): Promise<{ existing: ExistingDriveBackupInfo | null; folder: { id: string; name: string } }> {
  const raw = (folderInput ?? loadSavedDriveFolderInput()).trim();
  const explicitId = extractDriveFolderId(raw);

  if (explicitId) {
    const folder = await verifyDriveFolderAccess(explicitId);
    const existing = await findFileInDriveFolder(DRIVE_BACKUP_FILE_NAME, folder.id);
    return { existing, folder };
  }

  const fallback = await findFallbackDriveFolderId();
  const existing = await findFileInDriveFolder(DRIVE_BACKUP_FILE_NAME, fallback?.id ?? null);
  return {
    existing,
    folder: fallback ?? { id: '', name: DRIVE_FOLDER_NAME },
  };
}

async function upsertFileInDriveFolder(
  fileName: string,
  content: Blob | string,
  mimeType: string,
  folderId: string
): Promise<{ id: string; name: string; modifiedTime?: string }> {
  const existingFile = await findFileInDriveFolder(fileName, folderId);

  const boundary = `consumflota_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = existingFile
    ? { name: fileName, mimeType }
    : { name: fileName, parents: [folderId], mimeType };

  const headerPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footerPart = `\r\n--${boundary}--`;
  const multipartBody = new Blob([headerPart, content, footerPart]);

  const uploadUrl = existingFile
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingFile.id
      )}?uploadType=multipart&fields=id,name,modifiedTime&supportsAllDrives=true`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime&supportsAllDrives=true`;

  const res = await driveFetch(uploadUrl, {
    method: existingFile ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Nu s-a putut încărca fișierul „${fileName}” în Google Drive.${errText ? ` (${res.status})` : ''}`
    );
  }

  return (await res.json()) as { id: string; name: string; modifiedTime?: string };
}

async function grantWriterPermission(fileOrFolderId: string, emailAddress: string): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileOrFolderId
    )}/permissions?sendNotificationEmail=true&supportsAllDrives=true`,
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
        : `Nu s-a putut partaja fișierul către ${emailAddress}.`
    );
  }
}

export async function saveAllFleetDataToGoogleDrive(
  realState: AppStorageState,
  pin: string,
  extraFiles: DriveUploadFileItem[],
  targetEmail?: string,
  folderInput?: string
): Promise<DriveSyncMeta> {
  if (!hasSubstantialData(realState)) {
    throw new Error('Nu există date reale de salvat în Google Drive.');
  }

  const folder = await resolveTargetDriveFolder(folderInput);
  const encryptedContent = await exportEncryptedBackup(realState, pin);

  const backupUploaded = await upsertFileInDriveFolder(
    DRIVE_BACKUP_FILE_NAME,
    encryptedContent,
    'application/json; charset=UTF-8',
    folder.id
  );

  const savedFileNames: string[] = [backupUploaded.name || DRIVE_BACKUP_FILE_NAME];
  const uploadedIds: string[] = [backupUploaded.id];

  for (const fileItem of extraFiles) {
    const uploaded = await upsertFileInDriveFolder(
      fileItem.name,
      fileItem.blob,
      fileItem.mimeType,
      folder.id
    );
    savedFileNames.push(uploaded.name || fileItem.name);
    uploadedIds.push(uploaded.id);
  }

  const connectedEmail = auth.currentUser?.email || '';
  const cleanTarget = targetEmail?.trim() || '';
  let sharedWithEmail: string | undefined;

  if (
    cleanTarget &&
    isValidEmail(cleanTarget) &&
    cleanTarget.toLowerCase() !== connectedEmail.toLowerCase()
  ) {
    try {
      await grantWriterPermission(folder.id, cleanTarget);
      for (const fId of uploadedIds) {
        await grantWriterPermission(fId, cleanTarget);
      }
      sharedWithEmail = cleanTarget;
    } catch {
      // If user lacks permission to re-share a shared folder, files are still saved inside the folder
    }
  }

  const meta: DriveSyncMeta = {
    savedAt: backupUploaded.modifiedTime || new Date().toISOString(),
    accountEmail: connectedEmail,
    sharedWithEmail,
    fileName: backupUploaded.name || DRIVE_BACKUP_FILE_NAME,
    folderId: folder.id,
    folderName: folder.name,
    savedFileNames,
  };
  saveLastDriveSyncMeta(meta);
  return meta;
}

export async function saveRealDataToGoogleDrive(
  realState: AppStorageState,
  pin: string,
  targetEmail?: string,
  folderInput?: string
): Promise<DriveSyncMeta> {
  return saveAllFleetDataToGoogleDrive(realState, pin, [], targetEmail, folderInput);
}

export async function loadRealDataFromGoogleDrive(
  pin: string,
  folderInput?: string
): Promise<AppStorageState> {
  const { existing } = await checkExistingDriveBackup(folderInput);
  if (!existing) {
    throw new Error(
      `Nu s-a găsit fișierul „${DRIVE_BACKUP_FILE_NAME}” în folderul Google Drive specificat.`
    );
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      existing.id
    )}?alt=media&supportsAllDrives=true`
  );
  if (!res.ok) {
    throw new Error('Nu s-a putut descărca backup-ul din Google Drive.');
  }

  const text = await res.text();
  return importEncryptedBackup(text, pin);
}

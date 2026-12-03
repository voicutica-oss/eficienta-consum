import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

const TARGET_SHEET_STORAGE_KEY = 'consumflota_google_sheet_v1';

export const DEFAULT_GOOGLE_SHEET_ID = '1fcOYD0zoxUriZbnMN9-DTwoFED-HF5fL9myRZuqadSc';
export const DEFAULT_GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_GOOGLE_SHEET_ID}/edit`;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Access token is cached strictly in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const sheetMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/);
  if (sheetMatch?.[1]) return sheetMatch[1];

  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];

  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function buildSpreadsheetUrl(idOrInput: string): string {
  const id = extractSpreadsheetId(idOrInput);
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '';
}

export function loadSavedGoogleSheetInput(): string {
  try {
    const stored = localStorage.getItem(TARGET_SHEET_STORAGE_KEY);
    if (stored !== null && stored.trim().length > 0) return stored;
    return DEFAULT_GOOGLE_SHEET_URL;
  } catch {
    return DEFAULT_GOOGLE_SHEET_URL;
  }
}

export function saveGoogleSheetInput(input: string): void {
  try {
    const clean = input.trim();
    if (clean) {
      localStorage.setItem(TARGET_SHEET_STORAGE_KEY, clean);
    } else {
      localStorage.removeItem(TARGET_SHEET_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function initGoogleSheetsAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
): () => void {
  void getRedirectResult(auth)
    .then((result) => {
      if (!result) return;
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken && result.user) {
        cachedAccessToken = credential.accessToken;
        onAuthSuccess?.(result.user, cachedAccessToken);
      }
    })
    .catch(() => {
      // Ignore stale redirect errors on startup
    });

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

export async function getSheetsAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export function getCurrentSheetsUser(): User | null {
  return auth.currentUser;
}

export async function googleSheetsSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const provider = new GoogleAuthProvider();
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'select_account',
    });

    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Nu s-a putut obține permisiunea Google Sheets.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const code = (err as { code?: string; message?: string })?.code || '';
    const msg = (err as { message?: string })?.message || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Autentificarea Google a fost anulată.');
    }
    if (code === 'auth/unauthorized-domain') {
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'domeniul curent';
      throw new Error(
        `Domeniul „${host}” nu este autorizat pentru Google Login (Firebase Auth · proiect ${firebaseConfig.projectId}).`
      );
    }
    if (
      msg.toLowerCase().includes('disallowed_useragent') ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      throw new Error(
        'Google blochează autentificarea în WebView-ul APK Android. Folosește backup-ul local în folderul telefonului sau browserul Chrome.'
      );
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/web-storage-unsupported' ||
      msg.toLowerCase().includes('invalid')
    ) {
      if (Capacitor.isNativePlatform()) {
        try {
          const provider = new GoogleAuthProvider();
          for (const scope of SCOPES) {
            provider.addScope(scope);
          }
          await signInWithRedirect(auth, provider);
          throw new Error('Se redirecționează către Google...');
        } catch {
          // fall through to clear error below
        }
      }
      throw new Error(
        'Fereastra pop-up Google a fost blocată. Permite pop-up-urile pentru acest site sau folosește backup-ul local.'
      );
    }
    throw new Error(msg || 'Nu s-a putut realiza conectarea cu Google.');
  } finally {
    isSigningIn = false;
  }
}

export async function googleSheetsLogout(): Promise<void> {
  await signOut(auth);
  cachedAccessToken = null;
}

export async function authorizedGoogleFetch(
  url: string,
  init?: RequestInit
): Promise<Response> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('Sesiunea Google Sheets nu este activă. Conectează-te din nou cu Google.');
  }
  const headers = new Headers(init?.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    cachedAccessToken = null;
    throw new Error('Sesiunea Google a expirat. Reconectează-te cu Google.');
  }
  return res;
}

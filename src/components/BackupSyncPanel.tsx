import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { User } from 'firebase/auth';
import { AppStorageState } from '../types/fleet';
import {
  AutoBackupMeta,
  getAutoBackupMetaFromIdb,
  hasSubstantialData,
  loadLatestAutoBackupFromIdb,
} from '../utils/idbStorage';
import {
  disconnectPcFolder,
  getStoredPcFolderHandle,
  isPcFolderApiSupported,
  loadRealDataFromPcFolder,
  pickAndCreatePcFolder,
  saveRealDataToPcFolder,
} from '../utils/pcFolderSync';
import {
  deleteDriveBackupFile,
  getDriveAccessToken,
  getDriveBackupInfo,
  initDriveAuth,
  loadRealDataFromGoogleDrive,
  saveRealDataToGoogleDrive,
  signInWithGoogleDrive,
  signOutGoogleDrive,
} from '../utils/googleDriveSync';

interface BackupSyncPanelProps {
  realState: AppStorageState;
  pin: string;
  autoBackupMeta: AutoBackupMeta | null;
  onRunAutoBackupNow: () => Promise<void>;
  onRestoreState: (restored: AppStorageState) => void;
  onNotify: (msg: string) => void;
  pcFolderHandle: FileSystemDirectoryHandle | null;
  onPcFolderHandleChange: (handle: FileSystemDirectoryHandle | null) => void;
}

type ConfirmAction =
  | { kind: 'drive_save' }
  | { kind: 'drive_restore' }
  | { kind: 'drive_delete' }
  | { kind: 'pc_restore' }
  | { kind: 'idb_restore' }
  | null;

const TRIGGER_LABELS: Record<AutoBackupMeta['trigger'], string> = {
  interval_10m: 'automat la 10 min',
  page_unload: 'la închidere pagină',
  manual: 'manual',
};

export const BackupSyncPanel: React.FC<BackupSyncPanelProps> = ({
  realState,
  pin,
  autoBackupMeta,
  onRunAutoBackupNow,
  onRestoreState,
  onNotify,
  pcFolderHandle,
  onPcFolderHandleChange,
}) => {
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [driveHasToken, setDriveHasToken] = useState<boolean>(() => Boolean(getDriveAccessToken()));
  const [driveFileInfo, setDriveFileInfo] = useState<{
    folderExists: boolean;
    modifiedTime?: string;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [localIdbMeta, setLocalIdbMeta] = useState<AutoBackupMeta | null>(autoBackupMeta);

  useEffect(() => {
    setLocalIdbMeta(autoBackupMeta);
  }, [autoBackupMeta]);

  useEffect(() => {
    if (!localIdbMeta) {
      void getAutoBackupMetaFromIdb().then((m) => {
        if (m) setLocalIdbMeta(m);
      });
    }
  }, [localIdbMeta]);

  useEffect(() => {
    if (!pcFolderHandle) {
      void getStoredPcFolderHandle().then((h) => {
        if (h) onPcFolderHandleChange(h);
      });
    }
  }, [pcFolderHandle, onPcFolderHandleChange]);

  const refreshDriveStatus = useCallback(async () => {
    if (!getDriveAccessToken()) return;
    try {
      const info = await getDriveBackupInfo();
      setDriveFileInfo({
        folderExists: info.folderExists,
        modifiedTime: info.file?.modifiedTime,
      });
    } catch {
      // Ignore silent status check errors
    }
  }, []);

  useEffect(() => {
    const unsub = initDriveAuth(
      (user) => {
        setDriveUser(user);
        setDriveHasToken(true);
        void refreshDriveStatus();
      },
      (user) => {
        setDriveUser(user);
        setDriveHasToken(false);
      }
    );
    return () => unsub();
  }, [refreshDriveStatus]);

  const realCounts = {
    gits: realState.gits.length,
    volvo: realState.volvo.length,
    trucks: Object.keys(realState.fleet).length,
    drivers: Object.keys(realState.dept).length,
  };
  const hasReal = hasSubstantialData(realState);
  const pcSupported = isPcFolderApiSupported();

  const handleGoogleSignIn = async () => {
    try {
      setBusy('drive_auth');
      const { user } = await signInWithGoogleDrive();
      setDriveUser(user);
      setDriveHasToken(true);
      await refreshDriveStatus();
      onNotify(`Conectat la Google Drive (${user.email || 'cont Google'}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Conectarea cu Google Drive a eșuat.');
    } finally {
      setBusy(null);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleDrive();
    setDriveUser(null);
    setDriveHasToken(false);
    setDriveFileInfo(null);
    onNotify('Deconectat de la Google Drive.');
  };

  const handlePickPcFolder = async () => {
    try {
      setBusy('pc_pick');
      const { handle, folderLabel } = await pickAndCreatePcFolder();
      onPcFolderHandleChange(handle);
      if (hasReal) {
        await saveRealDataToPcFolder(handle, realState, pin, true);
        onNotify(`Folderul "${folderLabel}" a fost creat și datele reale au fost salvate.`);
      } else {
        onNotify(`Folderul "${folderLabel}" a fost conectat.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('abort')) return;
      if (msg.toLowerCase().includes('security') || msg.toLowerCase().includes('frame')) {
        onNotify(
          'Accesul la folderul PC necesită deschiderea aplicației în fereastră separată sau instalată pe PC (PWA), nu în iframe.'
        );
      } else {
        onNotify(msg || 'Nu s-a putut selecta folderul pe PC.');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleSaveToPcFolder = async () => {
    if (!pcFolderHandle) return;
    try {
      setBusy('pc_save');
      await saveRealDataToPcFolder(pcFolderHandle, realState, pin, true);
      onNotify('Datele reale au fost salvate în folderul PC (ConsumFlota_Date).');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Eroare la salvarea în folderul PC.');
    } finally {
      setBusy(null);
    }
  };

  const executeConfirmedAction = async () => {
    const act = confirmAction;
    setConfirmAction(null);
    if (!act) return;

    if (act.kind === 'idb_restore') {
      try {
        setBusy('idb_restore');
        const restored = await loadLatestAutoBackupFromIdb();
        if (!restored || !hasSubstantialData(restored)) {
          onNotify('Nu există un backup automat valid în IndexedDB.');
          return;
        }
        onRestoreState(restored);
        onNotify('Starea reală a fost restaurată din backup-ul automat IndexedDB.');
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'pc_restore' && pcFolderHandle) {
      try {
        setBusy('pc_restore');
        const restored = await loadRealDataFromPcFolder(pcFolderHandle, pin);
        onRestoreState(restored);
        onNotify('Datele reale au fost încărcate din folderul PC (ConsumFlota_Date).');
      } catch {
        onNotify('Nu s-a putut citi fișierul din folderul PC. Verifică PIN-ul și existența fișierului.');
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'drive_save') {
      try {
        setBusy('drive_save');
        const res = await saveRealDataToGoogleDrive(realState, pin);
        setDriveFileInfo({ folderExists: true, modifiedTime: res.modifiedTime });
        onNotify('Datele reale au fost salvate criptat în Google Drive (ConsumFlota_Date).');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Eroare la salvarea în Google Drive.');
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'drive_restore') {
      try {
        setBusy('drive_restore');
        const res = await loadRealDataFromGoogleDrive(pin);
        onRestoreState(res.state);
        onNotify('Datele reale au fost restaurate din Google Drive.');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Nu s-a putut restaura din Google Drive. Verifică PIN-ul.');
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'drive_delete') {
      try {
        setBusy('drive_delete');
        await deleteDriveBackupFile();
        setDriveFileInfo((prev) => (prev ? { ...prev, modifiedTime: undefined } : null));
        onNotify('Fișierul de backup din Google Drive a fost șters.');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Eroare la ștergerea fișierului din Drive.');
      } finally {
        setBusy(null);
      }
    }
  };

  const fmtDate = (iso?: string) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('ro-RO');
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Confirmation Modal / Banner for mutating or destructive operations */}
      {confirmAction && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-amber-950">
          <div className="font-bold text-xs">Confirmă acțiunea</div>
          <p className="text-[11px] leading-relaxed">
            {confirmAction.kind === 'drive_save' &&
              `Actualizezi fișierul criptat "consumflota_baza_date.cfbackup.json" din folderul "ConsumFlota_Date" pe Google Drive cu datele reale curente (${realCounts.gits} curse GITS, ${realCounts.volvo} rânduri Volvo, ${realCounts.trucks} camioane, ${realCounts.drivers} șoferi)?`}
            {confirmAction.kind === 'drive_restore' &&
              'Restaurezi datele reale din Google Drive? Datele locale curente nesalvate vor fi înlocuite cu versiunea din Drive.'}
            {confirmAction.kind === 'drive_delete' &&
              'Ștergi definitiv fișierul "consumflota_baza_date.cfbackup.json" din folderul "ConsumFlota_Date" de pe Google Drive? Această acțiune nu poate fi anulată.'}
            {confirmAction.kind === 'pc_restore' &&
              'Încarci datele din folderul local PC ("ConsumFlota_Date") și înlocuiești datele curente din browser?'}
            {confirmAction.kind === 'idb_restore' &&
              'Restaurezi ultima copie de siguranță reală salvată automat în IndexedDB?'}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              Anulează
            </button>
            <button
              type="button"
              onClick={() => void executeConfirmedAction()}
              className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white ${
                confirmAction.kind === 'drive_delete'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-slate-700 hover:bg-slate-800'
              }`}
            >
              {confirmAction.kind === 'drive_delete' ? 'Confirmă ștergerea' : 'Confirmă'}
            </button>
          </div>
        </div>
      )}

      {/* 1. Auto-Backup IndexedDB (10 min & Page Close) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Database className="h-3.5 w-3.5 text-slate-600" />
            <span>Backup Automat IndexedDB (la 10 min &amp; la închidere)</span>
          </div>
          <span className="text-[10px] font-semibold text-emerald-700">Doar date reale</span>
        </div>
        <p className="text-[11px] text-slate-500">
          Salvează automat exclusiv datele tale reale (niciodată datele fictive) la fiecare 10 minute și la închiderea paginii, ca protecție dacă browserul curăță localStorage.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
          {localIdbMeta ? (
            <span>
              Ultimul backup: <span className="font-semibold text-slate-900">{fmtDate(localIdbMeta.savedAt)}</span>{' '}
              ({TRIGGER_LABELS[localIdbMeta.trigger]}) · {localIdbMeta.gitsCount} GITS, {localIdbMeta.volvoCount} Volvo
            </span>
          ) : (
            <span className="text-slate-400">Niciun backup automat creat încă (se creează automat după import).</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!hasReal || busy !== null}
            onClick={() => void onRunAutoBackupNow()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Salvează backup acum</span>
          </button>
          {localIdbMeta && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirmAction({ kind: 'idb_restore' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <HardDriveDownload className="h-3 w-3" />
              <span>Restaurează din IndexedDB</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Local PC Folder (ConsumFlota_Date) */}
      <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <FolderOpen className="h-3.5 w-3.5 text-slate-600" />
            <span>Folder Local pe PC (ConsumFlota_Date)</span>
          </div>
          {pcFolderHandle && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              Conectat
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-500">
          Creează automat un folder <span className="font-semibold text-slate-700">ConsumFlota_Date</span> pe calculator unde aplicația salvează criptat datele reale, fără să fie nevoie să modifici fișierele manual.
        </p>

        {!pcSupported ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-500">
            Accesul direct la foldere nu este suportat pe acest dispozitiv/browser (folosește Google Drive pentru telefon sau Chrome/Edge pe PC).
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handlePickPcFolder()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{pcFolderHandle ? 'Schimbă Folder PC' : 'Alege / Creează Folder pe PC'}</span>
            </button>
            {pcFolderHandle && (
              <>
                <button
                  type="button"
                  disabled={!hasReal || busy !== null}
                  onClick={() => void handleSaveToPcFolder()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <HardDriveUpload className="h-3 w-3" />
                  <span>Salvează în Folder PC</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirmAction({ kind: 'pc_restore' })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <HardDriveDownload className="h-3 w-3" />
                  <span>Încarcă din Folder PC</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void disconnectPcFolder();
                    onPcFolderHandleChange(null);
                    onNotify('Folderul PC a fost deconectat.');
                  }}
                  className="ml-auto text-[11px] font-medium text-slate-500 hover:text-slate-800"
                >
                  Deconectează
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 3. Google Drive Folder Sync (ConsumFlota_Date) */}
      <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Cloud className="h-3.5 w-3.5 text-slate-600" />
            <span>Google Drive — Folder Privat (PC &amp; Telefon)</span>
          </div>
          {driveHasToken && driveUser && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 truncate max-w-[180px]">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{driveUser.email || 'Conectat'}</span>
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-500">
          Creează folderul privat <span className="font-semibold text-slate-700">ConsumFlota_Date</span> în Google Drive și sincronizează baza de date criptată cu PIN-ul tău între PC și telefon.
        </p>

        {Capacitor.isNativePlatform() ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
            În aplicația Android (APK), autentificarea Google OAuth prin popup este blocată de politica Google pentru WebView. Pentru transfer între telefon și PC din APK, folosește secțiunea <span className="font-semibold">Export / Import Manual Fișier Criptat (.cfbackup.json)</span> de mai jos.
          </div>
        ) : !driveHasToken ? (
          <div className="pt-0.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleGoogleSignIn()}
              className="inline-flex items-center gap-2.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-2xs hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>{busy === 'drive_auth' ? 'Se conectează...' : 'Sign in with Google'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {driveFileInfo && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                {driveFileInfo.modifiedTime
                  ? `Backup activ în Google Drive · Actualizat: ${fmtDate(driveFileInfo.modifiedTime)}`
                  : 'Conectat · Nu există încă un fișier salvat în folderul ConsumFlota_Date.'}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!hasReal || busy !== null}
                onClick={() => setConfirmAction({ kind: 'drive_save' })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <HardDriveUpload className="h-3.5 w-3.5" />
                <span>{busy === 'drive_save' ? 'Se salvează...' : 'Salvează în Google Drive'}</span>
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirmAction({ kind: 'drive_restore' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                <span>{busy === 'drive_restore' ? 'Se încarcă...' : 'Restaurează din Drive'}</span>
              </button>

              {driveFileInfo?.modifiedTime && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirmAction({ kind: 'drive_delete' })}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Șterge din Drive</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleGoogleSignOut()}
                className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800"
              >
                <LogOut className="h-3 w-3" />
                <span>Deconectează</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

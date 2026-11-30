import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { AppStorageState } from '../types/fleet';
import {
  AutoBackupMeta,
  getAutoBackupMetaFromIdb,
  hasSubstantialData,
  loadLatestAutoBackupFromIdb,
} from '../utils/idbStorage';
import {
  disconnectPcFolder,
  exportBackupToAnyPhoneFolder,
  getMobileFolderConnected,
  getStoredPcFolderHandle,
  isNativeMobileFolderSupported,
  isPcFolderApiSupported,
  loadRealDataFromMobileFolder,
  loadRealDataFromPcFolder,
  pickAndCreatePcFolder,
  saveRealDataToMobileFolder,
  saveRealDataToPcFolder,
  setMobileFolderConnected,
} from '../utils/pcFolderSync';
import { importEncryptedBackup } from '../utils/security';
import {
  checkExistingDriveBackup,
  DriveSyncMeta,
  getAccessToken,
  getCurrentDriveUser,
  googleDriveLogout,
  googleDriveSignIn,
  initDriveAuth,
  isValidEmail,
  loadLastDriveSyncMeta,
  loadRealDataFromGoogleDrive,
  loadSavedTargetDriveEmail,
  saveRealDataToGoogleDrive,
  saveTargetDriveEmail,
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
  | { kind: 'pc_restore' }
  | { kind: 'mobile_restore' }
  | { kind: 'idb_restore' }
  | { kind: 'drive_save'; overwriting: boolean; targetEmail: string; connectedEmail: string }
  | { kind: 'drive_restore'; connectedEmail: string }
  | null;

const TRIGGER_LABELS: Record<AutoBackupMeta['trigger'], string> = {
  interval_10m: 'automat la 10 min',
  page_unload: 'la închidere pagină',
  manual: 'manual',
};

const GoogleLogoSvg: React.FC = () => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    style={{ display: 'block' }}
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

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
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [localIdbMeta, setLocalIdbMeta] = useState<AutoBackupMeta | null>(autoBackupMeta);
  const [mobileFolderConnected, setMobileFolderConnectedState] = useState<boolean>(() =>
    getMobileFolderConnected()
  );

  // Google Drive state (token kept strictly in memory via googleDriveSync)
  const [targetDriveEmail, setTargetDriveEmail] = useState<string>(() => loadSavedTargetDriveEmail());
  const [driveUser, setDriveUser] = useState<User | null>(() => getCurrentDriveUser());
  const [needsDriveAuth, setNeedsDriveAuth] = useState<boolean>(true);
  const [driveMeta, setDriveMeta] = useState<DriveSyncMeta | null>(() => loadLastDriveSyncMeta());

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

  useEffect(() => {
    let mounted = true;
    void getAccessToken().then((tok) => {
      if (!mounted) return;
      if (tok && getCurrentDriveUser()) {
        setDriveUser(getCurrentDriveUser());
        setNeedsDriveAuth(false);
      }
    });
    const unsub = initDriveAuth(
      (user) => {
        if (!mounted) return;
        setDriveUser(user);
        setNeedsDriveAuth(false);
      },
      () => {
        if (!mounted) return;
        setDriveUser(getCurrentDriveUser());
        setNeedsDriveAuth(true);
      }
    );
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const hasReal = hasSubstantialData(realState);
  const pcSupported = isPcFolderApiSupported();
  const nativeMobile = isNativeMobileFolderSupported();

  const handleTargetEmailChange = (value: string) => {
    setTargetDriveEmail(value);
    saveTargetDriveEmail(value);
  };

  const handleDriveLogin = async () => {
    const cleanEmail = targetDriveEmail.trim();
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      onNotify('Introdu o adresă de email validă pentru Google Drive.');
      return;
    }
    try {
      setBusy('drive_auth');
      const res = await googleDriveSignIn(cleanEmail || undefined);
      setDriveUser(res.user);
      setNeedsDriveAuth(false);
      if (!cleanEmail && res.user.email) {
        handleTargetEmailChange(res.user.email);
      }
      onNotify(`Conectat la Google Drive cu contul ${res.user.email || 'Google'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Eroare la conectarea cu Google Drive.');
    } finally {
      setBusy(null);
    }
  };

  const handleDriveLogout = async () => {
    try {
      setBusy('drive_logout');
      await googleDriveLogout();
      setDriveUser(null);
      setNeedsDriveAuth(true);
      onNotify('Contul Google Drive a fost deconectat.');
    } finally {
      setBusy(null);
    }
  };

  const handlePrepareDriveSave = async () => {
    const token = await getAccessToken();
    if (!token || needsDriveAuth) {
      setNeedsDriveAuth(true);
      onNotify('Conectează-te mai întâi cu Google Drive.');
      return;
    }
    const cleanTarget = targetDriveEmail.trim();
    if (cleanTarget && !isValidEmail(cleanTarget)) {
      onNotify('Adresa de email introdusă nu este validă.');
      return;
    }
    try {
      setBusy('drive_check');
      const existing = await checkExistingDriveBackup();
      setConfirmAction({
        kind: 'drive_save',
        overwriting: Boolean(existing),
        targetEmail: cleanTarget,
        connectedEmail: driveUser?.email || '',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-a putut verifica Google Drive.';
      if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
        setNeedsDriveAuth(true);
      }
      onNotify(msg);
    } finally {
      setBusy(null);
    }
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
        onNotify(msg || 'Nu s-a putut selecta folderul.');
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

  const handleSaveToMobileFolder = async () => {
    try {
      setBusy('mobile_save');
      const res = await saveRealDataToMobileFolder(realState, pin, true);
      setMobileFolderConnectedState(true);
      onNotify(`Datele reale au fost salvate pe telefon în ${res.locationLabel}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Nu s-a putut salva în folderul de pe telefon.');
    } finally {
      setBusy(null);
    }
  };

  const handleExportToAnyPhoneFolder = async () => {
    try {
      setBusy('mobile_share');
      await exportBackupToAnyPhoneFolder(realState, pin);
      onNotify('Alege folderul sau aplicația unde vrei să salvezi backup-ul.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Nu s-a putut exporta fișierul de backup.');
    } finally {
      setBusy(null);
    }
  };

  const handleImportFromPhoneFile = async (file: File) => {
    try {
      setBusy('mobile_pick_file');
      const text = await file.text();
      const restored = await importEncryptedBackup(text, pin);
      onRestoreState(restored);
      onNotify(`Backup încărcat cu succes din fișierul „${file.name}”.`);
    } catch {
      onNotify('Nu s-a putut citi fișierul selectat. Verifică PIN-ul și formatul (.cfbackup.json).');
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

    if (act.kind === 'mobile_restore') {
      try {
        setBusy('mobile_restore');
        const restored = await loadRealDataFromMobileFolder(pin);
        onRestoreState(restored);
        onNotify('Datele reale au fost încărcate din folderul Documente/ConsumFlota_Date.');
      } catch {
        onNotify(
          'Nu s-a găsit fișierul în Documente/ConsumFlota_Date sau PIN-ul nu corespunde. Poți folosi și „Alege fișier din orice folder”.'
        );
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'drive_save') {
      try {
        setBusy('drive_save');
        const meta = await saveRealDataToGoogleDrive(
          realState,
          pin,
          act.targetEmail || undefined
        );
        setDriveMeta(meta);
        onNotify(
          meta.sharedWithEmail
            ? `Datele au fost salvate în Google Drive (${meta.accountEmail}) și partajate către ${meta.sharedWithEmail}.`
            : `Datele au fost salvate în Google Drive (${meta.accountEmail || 'cont Google'}).`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Eroare la salvarea în Google Drive.';
        if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
          setNeedsDriveAuth(true);
        }
        onNotify(msg);
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'drive_restore') {
      try {
        setBusy('drive_restore');
        const restored = await loadRealDataFromGoogleDrive(pin);
        onRestoreState(restored);
        onNotify('Datele reale au fost restaurate din Google Drive.');
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Nu s-a putut încărca backup-ul din Google Drive. Verifică PIN-ul.';
        if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
          setNeedsDriveAuth(true);
        }
        onNotify(msg);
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

  const connectedEmail = driveUser?.email || '';
  const cleanTargetEmail = targetDriveEmail.trim();
  const willShareDifferentEmail =
    Boolean(cleanTargetEmail) &&
    isValidEmail(cleanTargetEmail) &&
    Boolean(connectedEmail) &&
    cleanTargetEmail.toLowerCase() !== connectedEmail.toLowerCase();

  return (
    <div className="space-y-3 text-xs">
      {confirmAction && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-amber-950">
          <div className="font-bold text-xs">Confirmă acțiunea</div>
          <p className="text-[11px] leading-relaxed">
            {confirmAction.kind === 'pc_restore' &&
              'Încarci datele din folderul local PC ("ConsumFlota_Date") și înlocuiești datele curente din aplicație?'}
            {confirmAction.kind === 'mobile_restore' &&
              'Încarci datele din folderul telefonului ("Documente/ConsumFlota_Date") și înlocuiești datele curente din aplicație?'}
            {confirmAction.kind === 'idb_restore' &&
              'Restaurezi ultima copie de siguranță reală salvată automat în IndexedDB?'}
            {confirmAction.kind === 'drive_save' && (
              <>
                {confirmAction.overwriting
                  ? `Actualizezi și suprascrii backup-ul criptat „consumflota_baza_date.cfbackup.json” din Google Drive (${confirmAction.connectedEmail || 'contul conectat'})?`
                  : `Creezi și salvezi backup-ul criptat „consumflota_baza_date.cfbackup.json” în folderul „ConsumFlota_Date” din Google Drive (${confirmAction.connectedEmail || 'contul conectat'})?`}
                {confirmAction.targetEmail &&
                confirmAction.connectedEmail &&
                confirmAction.targetEmail.toLowerCase() !== confirmAction.connectedEmail.toLowerCase()
                  ? ` Backup-ul va fi partajat automat și cu adresa ${confirmAction.targetEmail}.`
                  : ''}
              </>
            )}
            {confirmAction.kind === 'drive_restore' &&
              `Încarci backup-ul din Google Drive (${confirmAction.connectedEmail || 'contul conectat'}) și înlocuiești datele curente din aplicație?`}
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
              className="rounded-lg bg-slate-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
            >
              Confirmă
            </button>
          </div>
        </div>
      )}

      {/* 1. Auto-Backup IndexedDB (10 min & Page Close) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Database className="h-3.5 w-3.5 text-slate-600" />
            <span>Backup Automat Local IndexedDB (la 10 min &amp; la închidere)</span>
          </div>
          <span className="text-[10px] font-semibold text-emerald-700">Pe dispozitiv</span>
        </div>
        <p className="text-[11px] text-slate-500">
          Salvează automat exclusiv datele tale reale (niciodată datele fictive) la fiecare 10 minute și la închiderea aplicației, local pe dispozitiv.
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

      {/* 2. Local Folder (PC & Telefon) */}
      <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <FolderOpen className="h-3.5 w-3.5 text-slate-600" />
            <span>Folder Local (PC &amp; Telefon — ConsumFlota_Date)</span>
          </div>
          {(pcFolderHandle || (nativeMobile && mobileFolderConnected)) && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              Conectat
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-500">
          {pcSupported
            ? 'Creează automat un folder ConsumFlota_Date pe calculator unde aplicația salvează criptat datele reale.'
            : 'Salvează backup-ul criptat în folderul Documente/ConsumFlota_Date sau alege orice folder/fișier de pe telefon.'}
        </p>

        {pcSupported ? (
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
        ) : nativeMobile ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasReal || busy !== null}
              onClick={() => void handleSaveToMobileFolder()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              <span>
                {busy === 'mobile_save'
                  ? 'Se salvează...'
                  : 'Salvează în Documente/ConsumFlota_Date'}
              </span>
            </button>

            <button
              type="button"
              disabled={!hasReal || busy !== null}
              onClick={() => void handleExportToAnyPhoneFolder()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Salvează în alt folder</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setConfirmAction({ kind: 'mobile_restore' })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <HardDriveDownload className="h-3.5 w-3.5" />
              <span>Încarcă din Documente</span>
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50">
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Alege fișier din orice folder</span>
              <input
                type="file"
                accept=".json,.cfbackup,application/json,*/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportFromPhoneFile(f);
                  e.target.value = '';
                }}
              />
            </label>

            {mobileFolderConnected && (
              <button
                type="button"
                onClick={() => {
                  setMobileFolderConnected(false);
                  setMobileFolderConnectedState(false);
                  onNotify('Sincronizarea cu folderul telefonului a fost oprită.');
                }}
                className="ml-auto text-[11px] font-medium text-slate-500 hover:text-slate-800"
              >
                Deconectează
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasReal || busy !== null}
              onClick={() => void handleExportToAnyPhoneFolder()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              <span>Salvează backup în Telefon</span>
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50">
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Alege fișier din folder Telefon</span>
              <input
                type="file"
                accept=".json,.cfbackup,application/json,*/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportFromPhoneFile(f);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
        )}
      </div>

      {/* 3. Google Drive Cloud Backup (with user-entered email) */}
      <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Cloud className="h-3.5 w-3.5 text-emerald-700" />
            <span>Google Drive (Cont &amp; Email ales de tine)</span>
          </div>
          {!needsDriveAuth && connectedEmail ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              Conectat: {connectedEmail}
            </span>
          ) : (
            <span className="text-[10px] font-medium text-slate-500">Neconectat</span>
          )}
        </div>

        <p className="text-[11px] text-slate-500">
          Introdu adresa de email Google în care dorești să se salveze backup-ul criptat (folderul{' '}
          <span className="font-semibold text-slate-700">ConsumFlota_Date</span> din Google Drive).
        </p>

        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <Mail className="h-3 w-3 text-slate-500" />
            <span>Email Google Drive destinație</span>
          </span>
          <input
            type="email"
            value={targetDriveEmail}
            onChange={(e) => handleTargetEmailChange(e.target.value)}
            placeholder="exemplu@gmail.com"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:bg-white focus:outline-none"
          />
        </label>

        {willShareDifferentEmail && !needsDriveAuth && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] text-emerald-900">
            Conectat ca <span className="font-semibold">{connectedEmail}</span> — la salvare, backup-ul va fi partajat automat și cu{' '}
            <span className="font-semibold">{cleanTargetEmail}</span> (sau apasă „Schimbă contul Google” pentru a te autentifica direct cu această adresă).
          </div>
        )}

        {driveMeta && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
            Ultima salvare Drive:{' '}
            <span className="font-semibold text-slate-900">{fmtDate(driveMeta.savedAt)}</span> · Cont:{' '}
            <span className="font-semibold text-slate-800">{driveMeta.accountEmail || '—'}</span>
            {driveMeta.sharedWithEmail ? (
              <span> · Partajat cu {driveMeta.sharedWithEmail}</span>
            ) : null}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {needsDriveAuth ? (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleDriveLogin()}
              className="gsi-material-button"
            >
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <GoogleLogoSvg />
                </div>
                <span className="gsi-material-button-contents">
                  {busy === 'drive_auth' ? 'Se conectează...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!hasReal || busy !== null}
                onClick={() => void handlePrepareDriveSave()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>{busy === 'drive_save' ? 'Se salvează...' : 'Salvează în Google Drive'}</span>
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  setConfirmAction({ kind: 'drive_restore', connectedEmail: connectedEmail })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                <span>Încarcă din Google Drive</span>
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDriveLogin()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <span>Schimbă contul Google</span>
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleDriveLogout()}
                className="ml-auto text-[11px] font-medium text-slate-500 hover:text-slate-800"
              >
                Deconectează
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

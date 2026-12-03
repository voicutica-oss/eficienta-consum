import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  Info,
  Mail,
  RefreshCw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { AnalysisSettings, AppStorageState, PendingImportTarget } from '../types/fleet';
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
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY } from '../utils/fleetEngine';
import { buildAllFleetExcelFilesForDrive } from '../utils/exporters';
import { saveTextFile } from '../utils/nativeFileSave';
import { GOOGLE_APPS_SCRIPT_CODE } from '../utils/appsScriptTemplate';
import {
  extendGoogleSheetFormulasAndPivots,
  inspectGoogleSpreadsheet,
  pullGoogleSheetToWorkbookFile,
  pushAppStateToGoogleSheet,
  SpreadsheetInspection,
} from '../utils/googleSheetsSync';
import {
  buildDriveFolderUrl,
  buildSpreadsheetUrl,
  checkExistingDriveBackup,
  DEFAULT_DRIVE_FOLDER_ID,
  downloadDriveFileBlob,
  DRIVE_BACKUP_FILE_NAME,
  DriveSyncMeta,
  ExistingDriveBackupInfo,
  extractDriveFolderId,
  extractSpreadsheetId,
  getAccessToken,
  getCurrentDriveUser,
  googleDriveLogout,
  googleDriveSignIn,
  initDriveAuth,
  isValidEmail,
  listDriveFiles,
  listDriveSpreadsheets,
  loadLastDriveSyncMeta,
  loadRealDataFromGoogleDrive,
  loadSavedDriveFolderInput,
  loadSavedGoogleSheetInput,
  loadSavedTargetDriveEmail,
  saveAllFleetDataToGoogleDrive,
  saveDriveFolderInput,
  saveGoogleSheetInput,
  saveTargetDriveEmail,
} from '../utils/googleDriveSync';

interface BackupSyncPanelProps {
  realState: AppStorageState;
  pin: string;
  autoBackupMeta: AutoBackupMeta | null;
  onRunAutoBackupNow: () => Promise<void>;
  onRestoreState: (restored: AppStorageState) => void;
  onQueueImport?: (target: PendingImportTarget, file: File) => void;
  onNotify: (msg: string) => void;
  pcFolderHandle: FileSystemDirectoryHandle | null;
  onPcFolderHandleChange: (handle: FileSystemDirectoryHandle | null) => void;
}

type ConfirmAction =
  | { kind: 'pc_restore' }
  | { kind: 'mobile_restore' }
  | { kind: 'idb_restore' }
  | {
      kind: 'drive_save';
      overwriting: boolean;
      targetEmail: string;
      connectedEmail: string;
      folderName: string;
      folderId: string;
      fileNames: string[];
    }
  | { kind: 'drive_restore'; connectedEmail: string; folderName: string }
  | {
      kind: 'sheets_push';
      sheetTitle: string;
      sheetId: string;
      tabsSummary: string[];
      pivotCount: number;
    }
  | {
      kind: 'sheets_extend';
      sheetTitle: string;
      sheetId: string;
      pivotCount: number;
    }
  | null;

const TRIGGER_LABELS: Record<AutoBackupMeta['trigger'], string> = {
  interval_10m: 'automat la 10 min',
  page_unload: 'la închidere pagină',
  manual: 'manual',
};

function readCurrentAnalysisSettings(): AnalysisSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AnalysisSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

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
  onQueueImport,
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
  const [targetDriveEmail, setTargetDriveEmail] = useState<string>(() =>
    loadSavedTargetDriveEmail()
  );
  const [driveFolderInput, setDriveFolderInput] = useState<string>(() =>
    loadSavedDriveFolderInput()
  );
  const [driveUser, setDriveUser] = useState<User | null>(() => getCurrentDriveUser());
  const [needsDriveAuth, setNeedsDriveAuth] = useState<boolean>(true);
  const [driveMeta, setDriveMeta] = useState<DriveSyncMeta | null>(() => loadLastDriveSyncMeta());
  const [driveFileInput, setDriveFileInput] = useState('');
  const [driveFileList, setDriveFileList] = useState<ExistingDriveBackupInfo[]>([]);
  const [loadingDriveFiles, setLoadingDriveFiles] = useState(false);

  // Live Google Sheets Sync state
  const [googleSheetInput, setGoogleSheetInput] = useState<string>(() =>
    loadSavedGoogleSheetInput()
  );
  const [sheetInspection, setSheetInspection] = useState<SpreadsheetInspection | null>(null);
  const [driveSheetsList, setDriveSheetsList] = useState<ExistingDriveBackupInfo[]>([]);
  const [showAppsScript, setShowAppsScript] = useState<boolean>(false);
  const [scriptCopied, setScriptCopied] = useState<boolean>(false);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(null);

  const handleGoogleSheetInputChange = (val: string) => {
    setGoogleSheetInput(val);
    saveGoogleSheetInput(val);
  };

  const handleFindSpreadsheetsInDrive = async () => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google.');
      return;
    }
    try {
      setBusy('sheets_search');
      const sheets = await listDriveSpreadsheets(driveFolderInput);
      setDriveSheetsList(sheets);
      if (sheets.length === 0) {
        onNotify('Nu s-au găsit foi Google Sheets în contul Google Drive.');
      } else {
        if (!googleSheetInput.trim()) {
          const consumMatch = sheets.find((s) =>
            s.name.toUpperCase().includes('CONSUM')
          );
          if (consumMatch) {
            const url = buildSpreadsheetUrl(consumMatch.id);
            handleGoogleSheetInputChange(url || consumMatch.id);
          }
        }
        onNotify(`Găsite ${sheets.length} foi Google Sheets în Google Drive.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Eroare la căutarea Google Sheets.';
      if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
        setNeedsDriveAuth(true);
      }
      onNotify(msg);
    } finally {
      setBusy(null);
    }
  };

  const handleInspectSpreadsheet = async (inputOverride?: string) => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google.');
      return;
    }
    const target = (inputOverride ?? googleSheetInput).trim();
    if (!extractSpreadsheetId(target)) {
      onNotify('Introdu link-ul complet al foii Google Sheet (docs.google.com/spreadsheets/d/...) sau alege-o cu „Caută în Drive”.');
      return;
    }
    try {
      setBusy('sheets_inspect');
      const info = await inspectGoogleSpreadsheet(target);
      setSheetInspection(info);
      onNotify(
        `Sheet „${info.title}”: ${info.tabs.length} foi (${info.pivots.length} tabele Pivot detectate).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-a putut verifica Google Sheet-ul.';
      if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
        setNeedsDriveAuth(true);
      }
      onNotify(msg);
    } finally {
      setBusy(null);
    }
  };

  const handlePullFromGoogleSheet = async () => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google.');
      return;
    }
    if (!extractSpreadsheetId(googleSheetInput)) {
      onNotify('Introdu sau selectează mai întâi foaia Google Sheet.');
      return;
    }
    try {
      setBusy('sheets_pull');
      const { file, inspection } = await pullGoogleSheetToWorkbookFile(googleSheetInput);
      setSheetInspection(inspection);
      if (onQueueImport) {
        onQueueImport('multi', file);
        onNotify(
          `Datele din Google Sheet „${inspection.title}” au fost descărcate pentru import și verificare.`
        );
      } else {
        onNotify(`Google Sheet „${inspection.title}” citit cu succes.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-au putut citi datele din Google Sheet.';
      if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
        setNeedsDriveAuth(true);
      }
      onNotify(msg);
    } finally {
      setBusy(null);
    }
  };

  const handlePreparePushToSheet = async () => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google.');
      return;
    }
    if (!extractSpreadsheetId(googleSheetInput)) {
      onNotify('Introdu sau selectează mai întâi foaia Google Sheet.');
      return;
    }
    if (!hasReal) {
      onNotify('Nu există date reale în aplicație de sincronizat în Google Sheet.');
      return;
    }
    try {
      setBusy('sheets_check');
      const info = await inspectGoogleSpreadsheet(googleSheetInput);
      setSheetInspection(info);
      const summary: string[] = [];
      if (info.matched.gits) summary.push(`${info.matched.gits.title} (${realState.gits.length} curse)`);
      if (info.matched.volvo) summary.push(`${info.matched.volvo.title} (${realState.volvo.length} rânduri)`);
      if (info.matched.camioane) {
        summary.push(`${info.matched.camioane.title} (${Object.keys(realState.fleet).length} camioane)`);
      }
      if (info.matched.soferi) {
        summary.push(`${info.matched.soferi.title} (${Object.keys(realState.dept).length} șoferi)`);
      }
      if (summary.length === 0) {
        onNotify(`În „${info.title}” nu s-au găsit foile GITS, IMPORT VOLVO, CAMIOANE sau SOFERI.`);
        return;
      }
      setConfirmAction({
        kind: 'sheets_push',
        sheetTitle: info.title,
        sheetId: info.spreadsheetId,
        tabsSummary: summary,
        pivotCount: info.pivots.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-a putut verifica Google Sheet-ul.';
      if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
        setNeedsDriveAuth(true);
      }
      onNotify(msg);
    } finally {
      setBusy(null);
    }
  };

  const handlePrepareExtendSheet = async () => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google.');
      return;
    }
    if (!extractSpreadsheetId(googleSheetInput)) {
      onNotify('Introdu sau selectează mai întâi foaia Google Sheet.');
      return;
    }
    try {
      setBusy('sheets_check');
      const info = await inspectGoogleSpreadsheet(googleSheetInput);
      setSheetInspection(info);
      setConfirmAction({
        kind: 'sheets_extend',
        sheetTitle: info.title,
        sheetId: info.spreadsheetId,
        pivotCount: info.pivots.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-a putut verifica Google Sheet-ul.';
      if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
        setNeedsDriveAuth(true);
      }
      onNotify(msg);
    } finally {
      setBusy(null);
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
      setScriptCopied(true);
      setTimeout(() => setScriptCopied(false), 2500);
      onNotify('Scriptul Google Apps Script a fost copiat. Lipește-l în Extensii → Apps Script.');
    } catch {
      onNotify('Folosește butonul „Descarcă .gs” dacă copierea automată este blocată.');
    }
  };

  const handleDownloadAppsScript = async () => {
    await saveTextFile(
      GOOGLE_APPS_SCRIPT_CODE,
      'ConsumFlota_AutoSync.gs',
      'text/plain;charset=utf-8'
    );
    onNotify('Fișierul ConsumFlota_AutoSync.gs a fost descărcat.');
  };

  const handleListDriveFiles = async () => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google Drive.');
      return;
    }
    try {
      setLoadingDriveFiles(true);
      const files = await listDriveFiles(driveFolderInput);
      setDriveFileList(files);
      onNotify(`Găsite ${files.length} fișiere în Google Drive.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Nu s-au putut lista fișierele din Google Drive.');
    } finally {
      setLoadingDriveFiles(false);
    }
  };

  const handleImportDriveFile = async (fileIdOrUrl: string) => {
    if (needsDriveAuth || !driveUser) {
      onNotify('Conectează-te mai întâi cu Google Drive.');
      return;
    }
    const cleanId = fileIdOrUrl.trim();
    if (!cleanId) {
      onNotify('Introdu un ID sau link Google Drive valid.');
      return;
    }
    try {
      setBusy('drive_import');
      const { blob, name, mimeType } = await downloadDriveFileBlob(cleanId);
      const file = new File([blob], name, { type: mimeType });

      if (name.toLowerCase().endsWith('.json') || name.toLowerCase().endsWith('.cfbackup')) {
        const text = await blob.text();
        const restored = await importEncryptedBackup(text, pin);
        onRestoreState(restored);
        onNotify(`Backup-ul „${name}” a fost importat cu succes din Google Drive.`);
      } else if (onQueueImport) {
        onQueueImport('multi', file);
        onNotify(`Fișierul „${name}” a fost descărcat din Google Drive și pregătit pentru import.`);
      } else {
        onNotify(`Fișier descărcat din Google Drive: ${name}`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Eroare la descărcarea fișierului din Google Drive.');
    } finally {
      setBusy(null);
    }
  };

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
        setDriveAuthError(null);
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

  const handleDriveFolderChange = (value: string) => {
    setDriveFolderInput(value);
    saveDriveFolderInput(value);
  };

  const handleDriveLogin = async () => {
    const cleanEmail = targetDriveEmail.trim();
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      onNotify('Introdu o adresă de email validă pentru Google Drive.');
      return;
    }
    try {
      setBusy('drive_auth');
      setDriveAuthError(null);
      const res = await googleDriveSignIn(cleanEmail || undefined);
      setDriveUser(res.user);
      setNeedsDriveAuth(false);
      if (!cleanEmail && res.user.email) {
        handleTargetEmailChange(res.user.email);
      }
      onNotify(`Conectat la Google Drive cu contul ${res.user.email || 'Google'}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Eroare la conectarea cu Google Drive.';
      setDriveAuthError(msg);
      onNotify(msg);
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
      setDriveAuthError(null);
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
    const cleanFolder = driveFolderInput.trim();
    if (cleanFolder && !extractDriveFolderId(cleanFolder)) {
      onNotify('Link-ul sau ID-ul folderului Google Drive nu este valid.');
      return;
    }

    try {
      setBusy('drive_check');
      const { existing, folder } = await checkExistingDriveBackup(cleanFolder || undefined);
      const excelFiles = buildAllFleetExcelFilesForDrive(realState, readCurrentAnalysisSettings());
      const fileNames = [DRIVE_BACKUP_FILE_NAME, ...excelFiles.map((f) => f.name)];

      setConfirmAction({
        kind: 'drive_save',
        overwriting: Boolean(existing),
        targetEmail: cleanTarget,
        connectedEmail: driveUser?.email || '',
        folderName: folder.name || 'ConsumFlota_Date',
        folderId: folder.id || DEFAULT_DRIVE_FOLDER_ID,
        fileNames,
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

  const handlePrepareDriveRestore = async () => {
    const token = await getAccessToken();
    if (!token || needsDriveAuth) {
      setNeedsDriveAuth(true);
      onNotify('Conectează-te mai întâi cu Google Drive.');
      return;
    }
    const cleanFolder = driveFolderInput.trim();
    try {
      setBusy('drive_check');
      const { folder } = await checkExistingDriveBackup(cleanFolder || undefined);
      setConfirmAction({
        kind: 'drive_restore',
        connectedEmail: driveUser?.email || '',
        folderName: folder.name || 'folderul configurat',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Nu s-a putut verifica folderul Google Drive.';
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
        const excelFiles = buildAllFleetExcelFilesForDrive(
          realState,
          readCurrentAnalysisSettings()
        );
        const meta = await saveAllFleetDataToGoogleDrive(
          realState,
          pin,
          excelFiles,
          act.targetEmail || undefined,
          driveFolderInput.trim() || undefined
        );
        setDriveMeta(meta);
        onNotify(
          `Salvate ${meta.savedFileNames?.length ?? 1} fișiere în folderul Google Drive „${
            meta.folderName || act.folderName
          }”.`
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
        const restored = await loadRealDataFromGoogleDrive(
          pin,
          driveFolderInput.trim() || undefined
        );
        onRestoreState(restored);
        onNotify('Datele reale au fost restaurate din folderul Google Drive.');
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
      return;
    }

    if (act.kind === 'sheets_push') {
      try {
        setBusy('sheets_push');
        const res = await pushAppStateToGoogleSheet(act.sheetId, realState);
        const refreshed = await inspectGoogleSpreadsheet(act.sheetId).catch(() => null);
        if (refreshed) setSheetInspection(refreshed);
        onNotify(
          `Sincronizat „${res.spreadsheetTitle}”: ${res.updatedTabs.join(', ')}. ${res.updatedPivotCount} tabele Pivot extinse automat.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Eroare la sincronizarea Google Sheet-ului.';
        if (msg.toLowerCase().includes('expirat') || msg.toLowerCase().includes('activă')) {
          setNeedsDriveAuth(true);
        }
        onNotify(msg);
      } finally {
        setBusy(null);
      }
      return;
    }

    if (act.kind === 'sheets_extend') {
      try {
        setBusy('sheets_extend');
        const res = await extendGoogleSheetFormulasAndPivots(act.sheetId);
        const refreshed = await inspectGoogleSpreadsheet(act.sheetId).catch(() => null);
        if (refreshed) setSheetInspection(refreshed);
        onNotify(
          `Extins „${res.spreadsheetTitle}”: ${res.extendedFormulaSheets.length} foi procesate și ${res.updatedPivotCount} tabele Pivot actualizate.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Eroare la extinderea formulelor și Pivot-ului.';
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
  const resolvedFolderUrl = buildDriveFolderUrl(driveFolderInput);
  const willShareDifferentEmail =
    Boolean(cleanTargetEmail) &&
    isValidEmail(cleanTargetEmail) &&
    Boolean(connectedEmail) &&
    cleanTargetEmail.toLowerCase() !== connectedEmail.toLowerCase();

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl border border-sky-200 bg-sky-50/75 p-3.5 space-y-1.5 text-sky-950">
        <div className="flex items-center gap-1.5 font-bold text-xs text-sky-900">
          <Info className="h-3.5 w-3.5 text-sky-700 shrink-0" />
          <span>Unde găsești backup-urile (de ce folderul Drive sau Telefon poate fi gol)</span>
        </div>
        <ul className="space-y-1 text-[11px] leading-relaxed text-sky-900/90">
          <li>
            <strong>1. Google Drive (Gmail):</strong> Nu se încarcă nimic automat în folder fără
            acordul tău. Conectează-te mai jos cu <strong>Sign in with Google</strong> și apasă{' '}
            <strong>Salvează tot în Folder Drive</strong> ca să apară fișierele în folderul Drive.
          </li>
          <li>
            <strong>2. Telefon:</strong> Dacă folosești aplicația din browser (Chrome), fișierul{' '}
            <code className="font-mono text-[10px]">.cfbackup.json</code> ajunge în folderul{' '}
            <strong>Descărcări (Downloads)</strong> al telefonului doar după ce apeși{' '}
            <strong>Descarcă backup în Telefon</strong>. În APK-ul Android instalat se salvează în{' '}
            <strong>Documente / ConsumFlota_Date</strong>.
          </li>
          <li>
            <strong>3. Automat (fără intervenție):</strong> Aplicația salvează automat la fiecare 10
            minute în memoria locală <strong>IndexedDB</strong> de mai jos (folosește{' '}
            <strong>Restaurează din IndexedDB</strong> dacă ai nevoie).
          </li>
        </ul>
      </div>

      {confirmAction && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-amber-950">
          <div className="font-bold text-xs">Confirmă acțiunea</div>
          <div className="text-[11px] leading-relaxed space-y-1.5">
            {confirmAction.kind === 'pc_restore' && (
              <p>
                Încarci datele din folderul local PC (&quot;ConsumFlota_Date&quot;) și înlocuiești
                datele curente din aplicație?
              </p>
            )}
            {confirmAction.kind === 'mobile_restore' && (
              <p>
                Încarci datele din folderul telefonului (&quot;Documente/ConsumFlota_Date&quot;) și
                înlocuiești datele curente din aplicație?
              </p>
            )}
            {confirmAction.kind === 'idb_restore' && (
              <p>Restaurezi ultima copie de siguranță reală salvată automat în IndexedDB?</p>
            )}
            {confirmAction.kind === 'drive_save' && (
              <>
                <p>
                  {confirmAction.overwriting
                    ? `Actualizezi și suprascrii toate fișierele în folderul Google Drive „${confirmAction.folderName}” (${confirmAction.connectedEmail || 'contul conectat'})?`
                    : `Salvezi toate datele și rapoartele în folderul Google Drive „${confirmAction.folderName}” (${confirmAction.connectedEmail || 'contul conectat'})?`}
                </p>
                <div className="rounded-lg border border-amber-200 bg-white/80 px-2.5 py-1.5 font-mono text-[10px] text-slate-800">
                  {confirmAction.fileNames.join(' · ')}
                </div>
                {confirmAction.targetEmail &&
                  confirmAction.connectedEmail &&
                  confirmAction.targetEmail.toLowerCase() !==
                    confirmAction.connectedEmail.toLowerCase() && (
                    <p>
                      Fișierele vor fi partajate automat și cu adresa{' '}
                      <span className="font-semibold">{confirmAction.targetEmail}</span>.
                    </p>
                  )}
              </>
            )}
            {confirmAction.kind === 'drive_restore' && (
              <p>
                Încarci backup-ul din folderul Google Drive „{confirmAction.folderName}” (
                {confirmAction.connectedEmail || 'contul conectat'}) și înlocuiești datele curente
                din aplicație?
              </p>
            )}
            {confirmAction.kind === 'sheets_push' && (
              <>
                <p>
                  Actualizezi foile din Google Sheet-ul{' '}
                  <span className="font-semibold">„{confirmAction.sheetTitle}”</span> cu datele
                  curente din aplicație (păstrând formulele și extinzând automat rândurile și
                  tabelele Pivot)?
                </p>
                <div className="rounded-lg border border-amber-200 bg-white/80 px-2.5 py-1.5 font-mono text-[10px] text-slate-800">
                  {confirmAction.tabsSummary.join(' · ')}
                  {confirmAction.pivotCount > 0
                    ? ` · ${confirmAction.pivotCount} tabele Pivot extinse`
                    : ''}
                </div>
              </>
            )}
            {confirmAction.kind === 'sheets_extend' && (
              <p>
                Extinzi automat formulele (coloanele calculate) până la ultimul rând cu date și
                mărești intervalul pentru toate cele{' '}
                <span className="font-semibold">{confirmAction.pivotCount} tabele Pivot</span> din
                Google Sheet-ul <span className="font-semibold">„{confirmAction.sheetTitle}”</span>?
              </p>
            )}
          </div>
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
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-900"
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
          Salvează automat exclusiv datele tale reale (niciodată datele fictive) la fiecare 10
          minute și la închiderea aplicației, local pe dispozitiv.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
          {localIdbMeta ? (
            <span>
              Ultimul backup:{' '}
              <span className="font-semibold text-slate-900">{fmtDate(localIdbMeta.savedAt)}</span>{' '}
              ({TRIGGER_LABELS[localIdbMeta.trigger]}) · {localIdbMeta.gitsCount} GITS,{' '}
              {localIdbMeta.volvoCount} Volvo
            </span>
          ) : (
            <span className="text-slate-400">
              Niciun backup automat creat încă (se creează automat după import).
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null}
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
          {nativeMobile
            ? 'Salvează backup-ul criptat în folderul Documente/ConsumFlota_Date sau alege orice folder/fișier de pe telefon.'
            : pcSupported
              ? 'Creează automat un folder ConsumFlota_Date pe calculator unde aplicația salvează criptat datele reale.'
              : 'În browserul de pe telefon, fișierul backup (.cfbackup.json) se salvează în folderul Descărcări (Downloads) al telefonului.'}
        </p>

        {nativeMobile ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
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
              disabled={busy !== null}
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
        ) : pcSupported ? (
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
                  disabled={busy !== null}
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
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleExportToAnyPhoneFolder()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <HardDriveUpload className="h-3.5 w-3.5" />
              <span>Descarcă backup în Telefon (Descărcări)</span>
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50">
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Încarcă fișier backup din Telefon</span>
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

      {/* 3. Google Drive Cloud Backup & Full Excel Reports in User Folder */}
      <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Cloud className="h-3.5 w-3.5 text-emerald-700" />
            <span>Google Drive — Salvare Completă &amp; Import Direct din Drive</span>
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
          Poți introduce link-ul sau ID-ul oricărui fișier sau Excel din Google Drive, ori poți lista fișierele recente din Drive pentru a le importa instant.
        </p>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={driveFileInput}
            onChange={(e) => setDriveFileInput(e.target.value)}
            placeholder="Link sau ID fișier Google Drive (Excel / Backup)..."
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:bg-white focus:outline-none"
          />
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy !== null || needsDriveAuth}
              onClick={() => void handleListDriveFiles()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              {loadingDriveFiles ? 'Se listează...' : 'Listare fișiere'}
            </button>
            <button
              type="button"
              disabled={busy !== null || needsDriveAuth || !driveFileInput.trim()}
              onClick={() => void handleImportDriveFile(driveFileInput)}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Importă din Drive
            </button>
          </div>
        </div>

        {driveFileList.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1 max-h-40 overflow-y-auto">
            <div className="text-[10px] font-bold text-slate-700 px-1">Fișiere recente în Google Drive:</div>
            {driveFileList.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 rounded px-2 py-1 text-[11px] hover:bg-slate-50"
              >
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-slate-800">{f.name}</span>
                  {f.modifiedTime && (
                    <span className="ml-2 text-slate-400 text-[10px]">{fmtDate(f.modifiedTime)}</span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {f.mimeType === 'application/vnd.google-apps.spreadsheet' && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => {
                        const url = buildSpreadsheetUrl(f.id);
                        handleGoogleSheetInputChange(url || f.id);
                        void handleInspectSpreadsheet(url || f.id);
                      }}
                      className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800"
                    >
                      Sheet Live
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setDriveFileInput(f.id);
                      void handleImportDriveFile(f.id);
                    }}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-900"
                  >
                    Importă
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
              <Mail className="h-3 w-3 text-slate-500" />
              <span>Email Google Drive</span>
            </span>
            <input
              type="email"
              value={targetDriveEmail}
              onChange={(e) => handleTargetEmailChange(e.target.value)}
              placeholder="voicutica@gmail.com"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </label>

          <div className="block space-y-1">
            <div className="flex items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-700">
              <label htmlFor="drive-folder-input" className="flex items-center gap-1.5">
                <FolderOpen className="h-3 w-3 text-slate-500" />
                <span>Link sau ID Folder Drive</span>
              </label>
              <a
                href={resolvedFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:underline"
              >
                <span>Deschide folder</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
            <input
              id="drive-folder-input"
              type="text"
              value={driveFolderInput}
              onChange={(e) => handleDriveFolderChange(e.target.value)}
              placeholder="https://drive.google.com/drive/folders/..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-slate-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {willShareDifferentEmail && !needsDriveAuth && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] text-emerald-900">
            Conectat ca <span className="font-semibold">{connectedEmail}</span> — la salvare,
            fișierele vor fi partajate și cu{' '}
            <span className="font-semibold">{cleanTargetEmail}</span> (sau apasă „Schimbă contul
            Google”).
          </div>
        )}

        {driveMeta && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 space-y-0.5">
            <div>
              Ultima salvare Drive:{' '}
              <span className="font-semibold text-slate-900">{fmtDate(driveMeta.savedAt)}</span> ·
              Folder:{' '}
              <span className="font-semibold text-slate-800">
                {driveMeta.folderName || 'ConsumFlota_Date'}
              </span>{' '}
              · Cont: <span className="font-semibold text-slate-800">{driveMeta.accountEmail || '—'}</span>
            </div>
            {driveMeta.savedFileNames && driveMeta.savedFileNames.length > 0 && (
              <div className="text-[10px] text-slate-500">
                Fișiere salvate: {driveMeta.savedFileNames.join(', ')}
              </div>
            )}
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
                disabled={busy !== null}
                onClick={() => void handlePrepareDriveSave()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>
                  {busy === 'drive_save' ? 'Se salvează tot...' : 'Salvează tot în Folder Drive'}
                </span>
              </button>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handlePrepareDriveRestore()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                <span>Încarcă din Folder Drive</span>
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

        {driveAuthError && (
          <div className="flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700" />
              <span>{driveAuthError}</span>
            </div>
            <button
              type="button"
              onClick={() => setDriveAuthError(null)}
              aria-label="Închide mesajul"
              className="shrink-0 rounded p-0.5 text-rose-700 hover:bg-rose-100"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      {/* 4. Live Google Sheets Sync (CONSUM NOU) & Auto-Extending Formula/Pivot Script */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Table2 className="h-3.5 w-3.5 text-emerald-700" />
            <span>Sincronizare Live Google Sheets (CONSUM NOU) &amp; Extindere Pivot</span>
          </div>
          {sheetInspection && (
            <span className="text-[10px] font-semibold text-emerald-800">
              {sheetInspection.title} · {sheetInspection.pivots.length} Pivot
            </span>
          )}
        </div>

        <p className="text-[11px] text-slate-600">
          Conectează foaia ta Google Sheet pentru sincronizare în ambele sensuri. La fiecare
          sincronizare sau adăugare de rânduri noi, aplicația lungește automat formulele și
          intervalul tuturor tabelelor Pivot.
        </p>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={googleSheetInput}
            onChange={(e) => handleGoogleSheetInputChange(e.target.value)}
            placeholder="Link Google Sheet (https://docs.google.com/spreadsheets/d/...)"
            className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy !== null || needsDriveAuth}
              onClick={() => void handleFindSpreadsheetsInDrive()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Search className="h-3 w-3" />
              <span>{busy === 'sheets_search' ? 'Se caută...' : 'Caută în Drive'}</span>
            </button>
            <button
              type="button"
              disabled={busy !== null || needsDriveAuth || !extractSpreadsheetId(googleSheetInput)}
              onClick={() => void handleInspectSpreadsheet()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className="h-3 w-3" />
              <span>{busy === 'sheets_inspect' ? 'Verific...' : 'Verifică'}</span>
            </button>
            {extractSpreadsheetId(googleSheetInput) && (
              <a
                href={buildSpreadsheetUrl(googleSheetInput)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                <span>Deschide</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {driveSheetsList.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1 max-h-36 overflow-y-auto">
            <div className="text-[10px] font-bold text-slate-700 px-1">
              Foi Google Sheets găsite în Drive:
            </div>
            {driveSheetsList.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 rounded px-2 py-1 text-[11px] hover:bg-slate-50"
              >
                <div className="min-w-0 truncate">
                  <span className="font-semibold text-slate-800">{s.name}</span>
                  {s.modifiedTime && (
                    <span className="ml-2 text-[10px] text-slate-400">
                      {fmtDate(s.modifiedTime)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    const url = buildSpreadsheetUrl(s.id);
                    handleGoogleSheetInputChange(url || s.id);
                    void handleInspectSpreadsheet(url || s.id);
                  }}
                  className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-800 shrink-0"
                >
                  Conectează
                </button>
              </div>
            ))}
          </div>
        )}

        {sheetInspection && (
          <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px] text-slate-700 space-y-1">
            <div className="font-semibold text-slate-900">
              {sheetInspection.title} — Foi detectate:
            </div>
            <div className="text-[11px] text-slate-600">
              {Object.entries(sheetInspection.matched)
                .filter(([, tab]) => Boolean(tab))
                .map(([, tab]) => `${tab!.title} (${tab!.rowCount} rânduri max)`)
                .join(' · ') || sheetInspection.tabs.map((t) => t.title).join(' · ')}
            </div>
            {sheetInspection.pivots.length > 0 && (
              <div className="text-[10px] text-emerald-800">
                Pivot detectate:{' '}
                {sheetInspection.pivots
                  .map(
                    (p) =>
                      `${p.hostSheetTitle} ← ${p.sourceSheetTitle} (rânduri ${p.currentStartRowIndex + 1}..${p.currentEndRowIndex})`
                  )
                  .join(' · ')}
              </div>
            )}
          </div>
        )}

        {needsDriveAuth ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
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
              <span className="text-[11px] text-slate-500">
                Autentifică-te cu Google pentru sincronizare directă în Google Sheets.
              </span>
            </div>
            {driveAuthError && (
              <div className="flex items-start justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700" />
                  <span>{driveAuthError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDriveAuthError(null)}
                  aria-label="Închide mesajul"
                  className="shrink-0 rounded p-0.5 text-rose-700 hover:bg-rose-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null || !extractSpreadsheetId(googleSheetInput)}
              onClick={() => void handlePullFromGoogleSheet()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              <span>
                {busy === 'sheets_pull'
                  ? 'Se descarcă...'
                  : 'Descarcă din Google Sheet → Aplicație'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy !== null || !hasReal || !extractSpreadsheetId(googleSheetInput)}
              onClick={() => void handlePreparePushToSheet()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <CloudUpload className="h-3.5 w-3.5 text-emerald-300" />
              <span>
                {busy === 'sheets_push'
                  ? 'Se sincronizează...'
                  : 'Sincronizează Aplicația → Google Sheet'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy !== null || !extractSpreadsheetId(googleSheetInput)}
              onClick={() => void handlePrepareExtendSheet()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>
                {busy === 'sheets_extend'
                  ? 'Se extinde...'
                  : 'Extinde Formule & Pivot în Sheet'}
              </span>
            </button>
          </div>
        )}

        {/* Copyable Google Apps Script section */}
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Code2 className="h-3.5 w-3.5 text-slate-700" />
              <span>
                Script Google Apps Script (.gs) — Auto-extindere directă în Google Sheets
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyAppsScript()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
              >
                {scriptCopied ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{scriptCopied ? 'Copiat' : 'Copiază Script'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadAppsScript()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3 w-3" />
                <span>Descarcă .gs</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAppsScript((prev) => !prev)}
                className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900"
              >
                {showAppsScript ? 'Ascunde codul' : 'Vezi codul'}
              </button>
            </div>
          </div>

          <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-slate-600 leading-relaxed">
            <li>
              Deschide foaia ta Google Sheet (<span className="font-semibold">CONSUM NOU</span>) →{' '}
              <span className="font-semibold text-slate-800">Extensii → Apps Script</span> și
              lipește scriptul copiat mai sus.
            </li>
            <li>
              În stânga la <span className="font-semibold text-slate-800">Servicii (+)</span>,
              adaugă <span className="font-semibold text-slate-800">Google Sheets API</span> (este
              necesar pentru prelungirea automată a tabelelor Pivot) și apasă Salvare.
            </li>
            <li>
              Reîncarcă foaia Google Sheet → din meniul nou{' '}
              <span className="font-semibold text-slate-800">ConsumFlota Sync</span> apasă{' '}
              <span className="font-semibold text-slate-800">
                Activează auto-extindere automată (Trigger)
              </span>
              . De acum, orice rând nou extinde automat formulele și intervalul Pivot.
            </li>
          </ol>

          {showAppsScript && (
            <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 font-mono text-[10px] leading-relaxed text-slate-100">
              <code>{GOOGLE_APPS_SCRIPT_CODE}</code>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

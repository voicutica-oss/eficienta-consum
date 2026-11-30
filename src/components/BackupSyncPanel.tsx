import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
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
  getStoredPcFolderHandle,
  isPcFolderApiSupported,
  loadRealDataFromPcFolder,
  pickAndCreatePcFolder,
  saveRealDataToPcFolder,
} from '../utils/pcFolderSync';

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

  const hasReal = hasSubstantialData(realState);
  const pcSupported = isPcFolderApiSupported();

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
      {confirmAction && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-amber-950">
          <div className="font-bold text-xs">Confirmă acțiunea</div>
          <p className="text-[11px] leading-relaxed">
            {confirmAction.kind === 'pc_restore' &&
              'Încarci datele din folderul local PC ("ConsumFlota_Date") și înlocuiești datele curente din aplicație?'}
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
          <span className="text-[10px] font-semibold text-emerald-700">Doar pe dispozitiv</span>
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
          Creează automat un folder <span className="font-semibold text-slate-700">ConsumFlota_Date</span> pe calculator unde aplicația salvează criptat datele reale, fără cloud.
        </p>

        {!pcSupported ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-500">
            Accesul direct la foldere este disponibil în Chrome/Edge pe PC. Pe telefon (APK) folosește salvarea automată IndexedDB și Export / Import Fișier Criptat (.cfbackup.json) din Securitate &amp; 2FA.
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
    </div>
  );
};

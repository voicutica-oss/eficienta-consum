import React, { useEffect, useState } from 'react';
import {
  Check,
  Code,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { AppStorageState, PendingImportTarget, SecuritySettings } from '../types/fleet';
import { AutoBackupMeta } from '../utils/idbStorage';
import {
  buildOtpAuthUri,
  exportEncryptedBackup,
  generateBase32Secret,
  generateTotpCode,
  getTotpSecondsRemaining,
  importEncryptedBackup,
} from '../utils/security';
import { BackupSyncPanel } from './BackupSyncPanel';
import { saveTextFile } from '../utils/nativeFileSave';

interface SecuritySettingsModalProps {
  open: boolean;
  security: SecuritySettings;
  realState: AppStorageState;
  autoBackupMeta: AutoBackupMeta | null;
  onRunAutoBackupNow: () => Promise<void>;
  pcFolderHandle: FileSystemDirectoryHandle | null;
  onPcFolderHandleChange: (handle: FileSystemDirectoryHandle | null) => void;
  onUpdateSecurity: (next: SecuritySettings) => void;
  onRestoreBackupState: (restored: AppStorageState) => void;
  onClearLocalData: () => void;
  onLockNow: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onQueueImport?: (target: PendingImportTarget, file: File) => void;
}

export const SecuritySettingsModal: React.FC<SecuritySettingsModalProps> = ({
  open,
  security,
  realState,
  autoBackupMeta,
  onRunAutoBackupNow,
  pcFolderHandle,
  onPcFolderHandleChange,
  onUpdateSecurity,
  onRestoreBackupState,
  onClearLocalData,
  onLockNow,
  onClose,
  onNotify,
  onQueueImport,
}) => {
  const [pin, setPin] = useState(security.pin);
  const [backupCode, setBackupCode] = useState(security.twoFactorCode);
  const [totpSecret, setTotpSecret] = useState(security.totpSecret);
  const [totpEnabled, setTotpEnabled] = useState(security.totpEnabled);
  const [lockEnabled, setLockEnabled] = useState(security.lockEnabled);
  const [autoLockMinutes, setAutoLockMinutes] = useState(security.autoLockMinutes);
  const [privacyModeActive, setPrivacyModeActive] = useState(security.privacyModeActive);
  const [codeProtectionEnabled, setCodeProtectionEnabled] = useState(security.codeProtectionEnabled ?? true);
  const [codeProtectionPassword, setCodeProtectionPassword] = useState(security.codeProtectionPassword || 'DMY2026!');
  const [showCodePass, setShowCodePass] = useState(false);

  const [liveTotp, setLiveTotp] = useState('');
  const [secRemaining, setSecRemaining] = useState(30);
  const [copiedKey, setCopiedKey] = useState(false);
  const [armClearData, setArmClearData] = useState(false);
  const [busyBackup, setBusyBackup] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPin(security.pin);
    setBackupCode(security.twoFactorCode);
    setTotpSecret(security.totpSecret || 'JBSWY3DPEHPK3PXP');
    setTotpEnabled(security.totpEnabled);
    setLockEnabled(security.lockEnabled);
    setAutoLockMinutes(security.autoLockMinutes);
    setPrivacyModeActive(security.privacyModeActive);
    setCodeProtectionEnabled(security.codeProtectionEnabled ?? true);
    setCodeProtectionPassword(security.codeProtectionPassword || 'DMY2026!');
    setArmClearData(false);
  }, [open, security]);

  useEffect(() => {
    if (!open || !totpSecret) return;
    const tick = () => {
      setLiveTotp(generateTotpCode(totpSecret));
      setSecRemaining(getTotpSecondsRemaining());
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [open, totpSecret]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = pin.trim();
    const cleanCode = backupCode.trim();
    if (cleanPin.length < 4) {
      onNotify('PIN-ul trebuie să aibă cel puțin 4 caractere.');
      return;
    }
    if (cleanCode.length < 4) {
      onNotify('Codul de rezervă 2FA trebuie să aibă cel puțin 4 caractere.');
      return;
    }
    onUpdateSecurity({
      pin: cleanPin,
      twoFactorCode: cleanCode,
      totpSecret: totpSecret.trim().toUpperCase(),
      totpEnabled,
      lockEnabled,
      autoLockMinutes,
      privacyModeActive,
      codeProtectionEnabled,
      codeProtectionPassword: codeProtectionPassword.trim() || 'DMY2026!',
    });
    onNotify('Setările de securitate, 2FA și protecție cod au fost salvate.');
    onClose();
  };

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(totpSecret);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      onNotify('Copiază manual cheia afișată.');
    }
  };

  const handleExportEncrypted = async () => {
    try {
      setBusyBackup(true);
      const encryptedJson = await exportEncryptedBackup(realState, pin);
      const filename = `ConsumFlota_Backup_Criptat_${new Date().toISOString().slice(0, 10)}.cfbackup.json`;
      await saveTextFile(encryptedJson, filename, 'application/json;charset=utf-8');
      onNotify('Backup criptat AES-256 generat. Îl poți salva sau muta offline pe Telefon sau PC.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Eroare la exportul criptat.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleImportEncrypted = async (file: File) => {
    try {
      setBusyBackup(true);
      const text = await file.text();
      const restored = await importEncryptedBackup(text, pin);
      onRestoreBackupState(restored);
      onNotify('Backup-ul criptat a fost decriptat și restaurat cu succes.');
    } catch {
      onNotify('Nu s-a putut decripta backup-ul. Verifică dacă PIN-ul curent corespunde cu cel folosit la export.');
    } finally {
      setBusyBackup(false);
    }
  };

  const otpUri = buildOtpAuthUri(totpSecret);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden my-auto">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-700 text-white">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                Securitate, 2FA Offline &amp; Protecție Date
              </h3>
              <p className="text-[11px] text-slate-500">
                Control confidențialitate, autentificare în 2 pași și sincronizare offline PC ↔ Telefon
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/60 hover:text-slate-900"
            aria-label="Închide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5 max-h-[82vh] overflow-y-auto text-xs">
          {/* 1. Privacy / Fictional Mode & Lock Policy */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="font-bold text-slate-900 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-slate-600" />
              <span>Protecție Publică &amp; Blocare Automată</span>
            </div>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="font-semibold text-slate-800">Mod Fictiv (Afișează doar date demo)</div>
                <div className="text-[11px] text-slate-500">
                  Ascunde instant datele reale și afișează exclusiv camioane și șoferi fictivi.
                </div>
              </div>
              <input
                type="checkbox"
                checked={privacyModeActive}
                onChange={(e) => setPrivacyModeActive(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-600"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer pt-2 border-t border-slate-200/70">
              <div>
                <div className="font-semibold text-slate-800">Cere autentificare în 2 pași la deschidere</div>
                <div className="text-[11px] text-slate-500">
                  Blochează accesul public la datele reale până la introducerea PIN + codului 2FA.
                </div>
              </div>
              <input
                type="checkbox"
                checked={lockEnabled}
                onChange={(e) => setLockEnabled(e.target.checked)}
                className="h-4 w-4 rounded accent-slate-700"
              />
            </label>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/70">
              <div>
                <div className="font-semibold text-slate-800">Auto-blocare la inactivitate</div>
                <div className="text-[11px] text-slate-500">Blochează ecranul automat dacă pleci de lângă PC/telefon.</div>
              </div>
              <select
                value={autoLockMinutes}
                onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none"
              >
                <option value={0}>Dezactivat</option>
                <option value={5}>5 minute</option>
                <option value={15}>15 minute</option>
                <option value={30}>30 minute</option>
              </select>
            </div>
          </div>

          {/* 2. Step 1 & Step 2 Credentials */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block rounded-xl border border-slate-200 p-3 space-y-1.5">
              <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                <KeyRound className="h-3.5 w-3.5 text-slate-500" />
                <span>Pasul 1 — PIN Acces (4-8 cifre)</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block rounded-xl border border-slate-200 p-3 space-y-1.5">
              <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
                <span>Pasul 2 — Cod Rezervă Offline</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={backupCode}
                onChange={(e) => setBackupCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-slate-600 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          {/* 3. Offline TOTP Authenticator Pairing */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">
                  Authenticator 2FA Offline (Google / Microsoft Authenticator)
                </div>
                <div className="text-[11px] text-slate-500">
                  Generează coduri din 6 cifre fără internet, sincronizate cu telefonul tău.
                </div>
              </div>
              <input
                type="checkbox"
                checked={totpEnabled}
                onChange={(e) => setTotpEnabled(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-600"
              />
            </div>

            {totpEnabled && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-slate-500">Cheie secretă (Base32) pentru aplicația Authenticator:</div>
                    <div className="mt-0.5 font-mono text-sm font-bold tracking-wider text-slate-900">
                      {totpSecret}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedKey ? 'Copiat' : 'Copiază'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTotpSecret(generateBase32Secret())}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      title="Generează o cheie secretă nouă"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Cheie nouă</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
                  <div className="text-[11px] text-slate-600">
                    Cod TOTP activ acum (valabil <span className="font-mono font-bold">{secRemaining}s</span>):
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-slate-800 px-2.5 py-1 font-mono text-sm font-bold tracking-widest text-emerald-400">
                      {liveTotp || '------'}
                    </span>
                    <a
                      href={otpUri}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      Deschide în Authenticator
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4. Protecție Cod Sursă & Parolă Dezvoltator (DMY SMART) */}
          <div className="rounded-xl border border-amber-300/80 bg-amber-50/40 p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700 shrink-0">
                  <Code className="h-4 w-4" />
                </div>
                <div>
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <span>Protecție Cod &amp; Anti-Inspectare</span>
                    <span className="rounded bg-amber-200/80 px-1.5 py-0.2 text-[10px] font-bold text-amber-800">
                      DMY SMART
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Blochează F12, click-dreapta și uneltele de inspectare pentru a preveni citirea sau copierea codului sursă.
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={codeProtectionEnabled}
                  onChange={(e) => setCodeProtectionEnabled(e.target.checked)}
                  className="h-4 w-4 rounded accent-amber-600"
                />
                <span className="text-xs font-semibold text-slate-800">
                  {codeProtectionEnabled ? 'Activ' : 'Inactiv'}
                </span>
              </label>
            </div>

            {codeProtectionEnabled && (
              <div className="rounded-lg border border-amber-200/70 bg-white p-3 space-y-2">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-800 flex items-center justify-between">
                    <span>Parolă Dezvoltator (pentru deblocare inspectare cod)</span>
                    <span className="text-[10px] font-normal text-slate-500">Doar programatorul autorizat</span>
                  </span>
                  <div className="relative">
                    <input
                      type={showCodePass ? 'text' : 'password'}
                      value={codeProtectionPassword}
                      onChange={(e) => setCodeProtectionPassword(e.target.value)}
                      placeholder="DMY2026!"
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 pr-9 font-mono text-xs font-bold text-slate-900 focus:border-amber-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCodePass(!showCodePass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      title={showCodePass ? 'Ascunde parola' : 'Arată parola'}
                    >
                      {showCodePass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </label>
                <p className="text-[10.5px] text-slate-500 leading-tight">
                  Dacă un programator încearcă să acceseze sursele (F12, Inspect Element sau Ctrl+U), ecranul se blochează și solicită această parolă.
                </p>
              </div>
            )}
          </div>

          {/* 5. Auto-Backup IndexedDB (10m) & Local PC Folder */}
          <BackupSyncPanel
            realState={realState}
            pin={pin}
            autoBackupMeta={autoBackupMeta}
            onRunAutoBackupNow={onRunAutoBackupNow}
            onRestoreState={onRestoreBackupState}
            onQueueImport={onQueueImport}
            onNotify={onNotify}
            pcFolderHandle={pcFolderHandle}
            onPcFolderHandleChange={onPcFolderHandleChange}
          />

          {/* 5. Manual Offline Encrypted File Transfer & Clear Data */}
          <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <WifiOff className="h-3.5 w-3.5 text-slate-600" />
              <span>Export / Import Manual Fișier Criptat (.cfbackup.json)</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyBackup}
                onClick={() => void handleExportEncrypted()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descarcă Backup Criptat</span>
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                <span>Încarcă Backup Criptat</span>
                <input
                  type="file"
                  accept=".json,.cfbackup,application/json,*/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportEncrypted(f);
                    e.target.value = '';
                  }}
                />
              </label>

              {!armClearData ? (
                <button
                  type="button"
                  onClick={() => setArmClearData(true)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Șterge date locale</span>
                </button>
              ) : (
                <div className="ml-auto flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClearLocalData();
                      setArmClearData(false);
                      onClose();
                    }}
                    className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700"
                  >
                    Confirmă ștergerea
                  </button>
                  <button
                    type="button"
                    onClick={() => setArmClearData(false)}
                    className="rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] text-slate-600"
                  >
                    Nu
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                onClose();
                onLockNow();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>Blochează acum</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Anulează
              </button>
              <button
                type="submit"
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors"
              >
                Salvează Setările
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

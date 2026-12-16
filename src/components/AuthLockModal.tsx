import React, { useState } from 'react';
import { Eye, KeyRound, Lock, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import { SecuritySettings } from '../types/fleet';
import { verifyTwoStepCode } from '../utils/security';
import { AppFooter } from './AppFooter';

interface AuthLockModalProps {
  security: SecuritySettings;
  canCancelToDemo?: boolean;
  hasLocalData?: boolean;
  onUnlock: () => void;
  onEnterDemoMode: () => void;
  onCancel?: () => void;
}

export const AuthLockModal: React.FC<AuthLockModalProps> = ({
  security,
  canCancelToDemo = false,
  hasLocalData = false,
  onUnlock,
  onEnterDemoMode,
  onCancel,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [pinInput, setPinInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    const correctPin = security.pin || '1234';
    if (pinInput.trim() === correctPin) {
      setErrorMsg(null);
      setStep(2);
    } else {
      setErrorMsg('PIN incorect. Verifică și încearcă din nou.');
    }
  };

  const handleVerify2FA = (e: React.FormEvent) => {
    e.preventDefault();
    const res = verifyTwoStepCode(codeInput, security);
    if (res.valid) {
      setErrorMsg(null);
      setPinInput('');
      setCodeInput('');
      setStep(1);
      onUnlock();
    } else {
      setErrorMsg(
        security.totpEnabled
          ? 'Cod 2FA incorect. Introdu codul din Authenticator sau codul de rezervă offline.'
          : 'Cod 2FA de rezervă incorect.'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/90 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-white shadow-2xl space-y-5 my-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-300 shrink-0">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold leading-tight">
                Autentificare în 2 Pași
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Protecție date confidențiale · Offline PC &amp; Telefon
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-medium text-slate-300 shrink-0">
            <WifiOff className="h-3 w-3 text-slate-400" />
            Offline Ready
          </span>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold">
          <div
            className={`rounded-lg border px-3 py-1.5 text-center transition-colors ${
              step === 1
                ? 'border-slate-500 bg-slate-800 text-white'
                : 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
            }`}
          >
            1. PIN Acces {step === 2 ? '✓' : ''}
          </div>
          <div
            className={`rounded-lg border px-3 py-1.5 text-center transition-colors ${
              step === 2
                ? 'border-slate-500 bg-slate-800 text-white'
                : 'border-slate-800 bg-slate-900/50 text-slate-500'
            }`}
          >
            2. Cod 2FA (TOTP / Rezervă)
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleVerifyPin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Pasul 1: Introdu PIN-ul de acces
              </label>
              <div className="relative mt-1.5">
                <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  autoFocus
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="••••"
                  className="w-full rounded-xl border border-slate-700 bg-slate-800/90 pl-10 pr-4 py-2.5 font-mono text-base tracking-widest text-white placeholder-slate-500 focus:border-slate-400 focus:outline-none"
                />
              </div>
              {security.pin === '1234' && (
                <p className="mt-1.5 text-[11px] text-slate-400">
                  PIN implicit inițial: <span className="font-mono font-bold text-slate-200">1234</span> (îl poți schimba după autentificare).
                </p>
              )}
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500 transition-colors"
            >
              Continuă la Pasul 2 &rarr;
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify2FA} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Pasul 2: Cod 2FA (Authenticator sau Cod Rezervă)
              </label>
              <div className="relative mt-1.5">
                <Smartphone className="absolute left-3.5 top-3 h-4 w-4 text-emerald-400" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  autoFocus
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="6 cifre"
                  className="w-full rounded-xl border border-slate-700 bg-slate-800/90 pl-10 pr-4 py-2.5 font-mono text-base tracking-widest text-white placeholder-slate-500 focus:border-slate-400 focus:outline-none"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-400">
                Introdu codul din aplicația Authenticator (funcționează 100% offline)
                {security.twoFactorCode === '998877' ? (
                  <>
                    {' '}sau codul de rezervă inițial:{' '}
                    <span className="font-mono font-bold text-emerald-400">998877</span>
                  </>
                ) : (
                  ' sau codul tău de rezervă configurat.'
                )}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setErrorMsg(null);
                }}
                className="w-1/3 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-700 transition-colors"
              >
                &larr; Înapoi
              </button>
              <button
                type="submit"
                className="w-2/3 rounded-xl bg-gradient-to-b from-emerald-600 to-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow hover:from-emerald-500 hover:to-emerald-600 transition-all"
              >
                Deblocare Date Reale
              </button>
            </div>
          </form>
        )}

        <div className="border-t border-slate-800 pt-4 space-y-2.5">
          {canCancelToDemo && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
            >
              Rămâi în Mod Fictiv (Demo)
            </button>
          ) : (
            <button
              type="button"
              onClick={onEnterDemoMode}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <Eye className="h-3.5 w-3.5 text-slate-400" />
              <span>Deschide în Mod Public (Doar Date Fictive)</span>
            </button>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-800/40 p-3 text-[11px] text-slate-400 space-y-1.5">
            <div className="flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-300 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-slate-200">Protecție Anti-Expunere:</span> Datele reale ale flotei nu sunt încărcate în interfață fără autentificare în 2 pași. Dacă aplicația este accesată public fără cod, sunt afișate exclusiv date fictive.
              </div>
            </div>
            <div className="border-t border-slate-700/60 pt-1.5 text-[10px] text-slate-400">
              {hasLocalData
                ? '✓ Date salvate local detectate pe acest dispozitiv (protejate până la deblocare).'
                : 'ℹ Nicio arhivă locală găsită încă pe această adresă/browser — după deblocare poți importa Excel-ul sau restaura un backup criptat (.cfbackup.json).'}
            </div>
          </div>

          <AppFooter compact className="border-amber-900/50" />
        </div>
      </div>
    </div>
  );
};

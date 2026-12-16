import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { SecuritySettings } from '../types/fleet';

interface CodeProtectionGuardProps {
  security: SecuritySettings;
  onNotify?: (msg: string) => void;
}

export const CodeProtectionGuard: React.FC<CodeProtectionGuardProps> = ({
  security,
  onNotify,
}) => {
  const isProtectionActive = security.codeProtectionEnabled ?? true;
  const expectedPassword = (security.codeProtectionPassword || 'DMY2026!').trim();

  const [isDevUnlocked, setIsDevUnlocked] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [promptReason, setPromptReason] = useState<string>('');
  const [inputPass, setInputPass] = useState('');
  const [showPassText, setShowPassText] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [contextToast, setContextToast] = useState(false);

  // Keyboard shortcut interception & DevTools prevention
  useEffect(() => {
    if (!isProtectionActive || isDevUnlocked) return;

    // Console branding warning
    try {
      console.clear();
      console.warn(
        '%c🔒 COD SURSĂ PROTEJAT — DMY SMART © 2026\nToate drepturile rezervate. Copierea, dezasamblarea sau inspectarea neautorizată este interzisă prin lege.',
        'color: #f59e0b; font-size: 14px; font-weight: bold; padding: 6px;'
      );
    } catch {
      // ignore
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      // F12
      const isF12 = e.key === 'F12';
      // Ctrl+Shift+I / Cmd+Option+I (Inspect)
      const isInspect =
        (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'I' || e.key === 'i');
      // Ctrl+Shift+J / Cmd+Option+J (Console)
      const isConsole =
        (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'J' || e.key === 'j');
      // Ctrl+Shift+C / Cmd+Option+C (Element picker)
      const isElementPicker =
        (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'C' || e.key === 'c');
      // Ctrl+U / Cmd+Option+U (View Source)
      const isViewSource =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        (e.key === 'U' || e.key === 'u' || e.keyCode === 85);
      // Ctrl+S / Cmd+S (Save webpage HTML)
      const isSavePage =
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        (e.key === 'S' || e.key === 's' || e.keyCode === 83);

      if (isF12 || isInspect || isConsole || isElementPicker || isViewSource || isSavePage) {
        e.preventDefault();
        e.stopPropagation();
        setPromptReason(
          isViewSource
            ? 'Vizualizarea codului sursă este protejată prin parolă.'
            : isSavePage
              ? 'Salvarea fișierelor sursă este restricționată.'
              : 'Uneltele de depanare / inspectare cod sunt protejate prin parolă.'
        );
        setShowPrompt(true);
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      // Prevent standard browser context menu (Inspect Element)
      e.preventDefault();
      setContextToast(true);
      setTimeout(() => setContextToast(false), 3000);
    };

    // Monitor DevTools window dimensions heuristic (skip inside iframe containers like preview panes)
    const checkDevToolsOpen = () => {
      if (window.self !== window.top) return;
      const widthThreshold = window.outerWidth - window.innerWidth > 160;
      const heightThreshold = window.outerHeight - window.innerHeight > 160;
      if (widthThreshold || heightThreshold) {
        if (!isDevUnlocked && !showPrompt) {
          setPromptReason('Uneltele de dezvoltator (DevTools) au fost detectate.');
          setShowPrompt(true);
        }
      }
    };

    const interval = window.setInterval(checkDevToolsOpen, 1500);
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('contextmenu', handleContextMenu, { capture: true });

    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('contextmenu', handleContextMenu, { capture: true });
      window.clearInterval(interval);
    };
  }, [isProtectionActive, isDevUnlocked, showPrompt]);

  const handleUnlockDev = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputPass.trim() === expectedPassword) {
      setIsDevUnlocked(true);
      setShowPrompt(false);
      setInputPass('');
      setErrorMsg(null);
      if (onNotify) {
        onNotify('Acces Dezvoltator autorizat cu succes.');
      }
    } else {
      setErrorMsg('Parolă incorectă. Accesul la codul aplicației este restricționat.');
    }
  };

  return (
    <>
      {/* Right-click Protection Toast Notification */}
      {contextToast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-2xl border border-amber-500/50 bg-slate-950/95 px-4 py-3 text-xs text-white shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-top-2">
          <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0" />
          <div>
            <span className="font-bold text-amber-400">Cod Sursă Protejat — DMY SMART:</span>{' '}
            Inspectarea elementelor și click-dreapta sunt restricționate.
          </div>
          <button
            type="button"
            onClick={() => {
              setContextToast(false);
              setPromptReason('Autentificare dezvoltator pentru inspectare cod:');
              setShowPrompt(true);
            }}
            className="ml-2 rounded-lg bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/30 transition-colors"
          >
            Deblochează
          </button>
        </div>
      )}

      {/* Developer Code Password Prompt Modal */}
      {showPrompt && !isDevUnlocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 p-6 text-white shadow-2xl space-y-4 animate-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400 shrink-0">
                <Lock className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <span>Protecție Cod Sursă</span>
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                    DMY SMART
                  </span>
                </h3>
                <p className="mt-0.5 text-xs text-slate-300">
                  {promptReason || 'Codul aplicației și algoritmii de calcul sunt protejați prin parolă.'}
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-300">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleUnlockDev} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Parolă Dezvoltator / Programator
                </label>
                <div className="relative mt-1.5">
                  <KeyRound className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type={showPassText ? 'text' : 'password'}
                    value={inputPass}
                    onChange={(e) => setInputPass(e.target.value)}
                    placeholder="Introdu parola pentru deblocare..."
                    autoFocus
                    className="w-full rounded-xl border border-slate-700 bg-slate-800/90 pl-10 pr-10 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassText(!showPassText)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-200"
                    title={showPassText ? 'Ascunde parola' : 'Arată parola'}
                  >
                    {showPassText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Introduceți parola de dezvoltator configurată în Setări Securitate.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowPrompt(false);
                    setErrorMsg(null);
                    setInputPass('');
                  }}
                  className="w-1/3 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 transition-colors"
                >
                  Închide
                </button>
                <button
                  type="submit"
                  className="w-2/3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:from-amber-500 hover:to-amber-600 transition-all flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Deblochează Cod</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

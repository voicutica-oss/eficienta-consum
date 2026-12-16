import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface AppFooterProps {
  className?: string;
  compact?: boolean;
}

export const AppFooter: React.FC<AppFooterProps> = ({ className = '', compact = false }) => {
  if (compact) {
    return (
      <footer className={`rounded-xl border border-amber-900/40 bg-gradient-to-b from-stone-950 via-slate-950 to-black p-3 text-center shadow-lg ${className}`}>
        <div className="flex items-center justify-center gap-1.5 text-xs font-bold tracking-wide text-amber-500">
          <ShieldCheck className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>© 2026 DMY SMART · Toate drepturile rezervate</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[10px] font-medium text-slate-300">
          <span>✨ Un vis</span>
          <span className="text-slate-600">·</span>
          <span>🔥 O pasiune</span>
          <span className="text-slate-600">·</span>
          <span>⚙️ Multă muncă</span>
          <span className="text-slate-600">—</span>
          <span className="font-semibold text-amber-400">🏆 Așa se clădește performanța!</span>
        </div>
      </footer>
    );
  }

  return (
    <footer
      className={`mt-10 rounded-2xl border border-amber-900/35 bg-gradient-to-b from-stone-950 via-slate-950 to-black px-4 py-4 sm:py-5 text-center shadow-2xl transition-all ${className}`}
    >
      <div className="mx-auto max-w-4xl space-y-1.5">
        {/* Copyright Line */}
        <div className="inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-bold tracking-wide text-amber-500">
          <ShieldCheck className="h-4 w-4 text-amber-500 shrink-0" />
          <span>© 2026 DMY SMART · Toate drepturile rezervate</span>
        </div>

        {/* Motto Line without 'O cheie' */}
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] sm:text-xs font-semibold text-slate-200">
          <span className="whitespace-nowrap">✨ Un vis</span>
          <span className="text-slate-600 select-none">·</span>
          <span className="whitespace-nowrap">🔥 O pasiune</span>
          <span className="text-slate-600 select-none">·</span>
          <span className="whitespace-nowrap">⚙️ Multă muncă</span>
          <span className="text-slate-600 select-none">—</span>
          <span className="whitespace-nowrap text-amber-400 font-bold">🏆 Așa se clădește performanța!</span>
        </div>
      </div>
    </footer>
  );
};

import React from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, install } = usePWAInstall();
  if (!isInstallable) return null;

  return (
    <button
      type="button"
      onClick={() => {
        void install();
      }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
      title="Instalează aplicația Consum Flotă pe dispozitiv"
    >
      <Download className="h-3.5 w-3.5" />
      <span>Instalează aplicația</span>
    </button>
  );
};

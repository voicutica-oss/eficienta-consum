import React from 'react';
import { Download, FileText, Menu, Search, Upload, X } from 'lucide-react';
import { SheetTab } from '../types/fleet';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeTab: SheetTab;
  searchQuery: string;
  onChangeSearch: (next: string) => void;
  onOpenMobileMenu: () => void;
  onGoToImport: () => void;
  onExportWorkbook: () => void;
  onExportPdf: () => void;
  exportingPdf?: boolean;
}

const TAB_TITLES: Record<SheetTab, { section: string; page: string }> = {
  dashboard: { section: 'Panou principal', page: 'Dashboard Flotă — KPI & Status' },
  evolutie_soferi: { section: 'Analiză șoferi', page: 'Evoluție Șoferi pe Luni' },
  analiza: { section: 'Rezultate', page: 'ANALIZA' },
  analiza2: { section: 'Rezultate', page: 'analiza 2' },
  costuri: { section: 'Financiar', page: 'Calculator Costuri & Tarif Minim / KM' },
  volvo: { section: 'Date & Calcule', page: 'IMPORT VOLVO (49 coloane A–AW)' },
  gits: { section: 'Date sursă', page: 'GITS' },
  camioane: { section: 'Nomenclator', page: 'CAMIOANE' },
  soferi: { section: 'Nomenclator', page: 'SOFERI' },
  import: { section: 'Configurare', page: 'Import Excel / CSV & Gestionare' },
};

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  searchQuery,
  onChangeSearch,
  onOpenMobileMenu,
  onGoToImport,
  onExportWorkbook,
  onExportPdf,
  exportingPdf = false,
}) => {
  const current = TAB_TITLES[activeTab];
  const showSearch = activeTab === 'gits' || activeTab === 'volvo';

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 backdrop-blur-md px-4 sm:px-6">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors lg:hidden"
          aria-label="Deschide meniul"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2 text-sm min-w-0 truncate">
          <span className="text-slate-400 font-medium hidden md:inline whitespace-nowrap">
            {current.section}
          </span>
          <span className="text-slate-300 hidden md:inline" aria-hidden="true">
            /
          </span>
          <h1 className="font-display font-bold tracking-tight text-slate-950 truncate">
            {current.page}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {showSearch && (
          <div className="relative hidden sm:block w-52 lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onChangeSearch(e.target.value)}
              placeholder="Caută șofer / camion..."
              className="w-full rounded-xl border border-slate-200/90 bg-slate-50/80 py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onChangeSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Șterge căutarea"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        <PWAInstallButton />

        <button
          type="button"
          onClick={onGoToImport}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 transition-all duration-150 whitespace-nowrap shrink-0"
        >
          <Upload className="h-3 w-3 text-slate-500" />
          <span>Importă</span>
        </button>

        <button
          type="button"
          onClick={onExportPdf}
          disabled={exportingPdf}
          title="Exportă analiza sau graficele curente în format PDF"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 transition-all duration-150 whitespace-nowrap shrink-0"
        >
          <FileText className="h-3 w-3 text-red-600" />
          <span>{exportingPdf ? 'PDF...' : 'Exportă PDF'}</span>
        </button>

        <button
          type="button"
          onClick={onExportWorkbook}
          title="Exportă analiza completă (.xlsx)"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white shadow-xs hover:bg-emerald-800 active:scale-[0.99] transition-all duration-150 whitespace-nowrap shrink-0"
        >
          <Download className="h-3 w-3 text-emerald-400" />
          <span>Export analiza</span>
        </button>
      </div>
    </header>
  );
};

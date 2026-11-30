import React, { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  RotateCcw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  TrendingUp,
  Truck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { AnalysisSettings, SecuritySettings, SheetTab, ValidationIssues } from '../types/fleet';
import { DEFAULT_SETTINGS } from '../utils/fleetEngine';

interface SidebarProps {
  activeTab: SheetTab;
  onSelectTab: (tab: SheetTab) => void;
  gitsCount: number;
  volvoCount: number;
  trucksCount: number;
  driversCount: number;
  issues: ValidationIssues;
  settings: AnalysisSettings;
  onUpdateSettings: (next: AnalysisSettings) => void;
  security: SecuritySettings;
  isAuthenticated: boolean;
  onTogglePrivacyMode: (active: boolean) => void;
  onOpenSecurityModal: () => void;
  onLockApp: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  gitsCount,
  volvoCount,
  trucksCount,
  driversCount,
  issues,
  settings,
  onUpdateSettings,
  security,
  isAuthenticated,
  onTogglePrivacyMode,
  onOpenSecurityModal,
  onLockApp,
  mobileOpen,
  onCloseMobile,
}) => {
  const [paramsOpen, setParamsOpen] = useState(false);
  const truckIssueCount = issues.missingTrucks.length + issues.incompleteTrucks.length;
  const driverIssueCount = issues.missingDrivers.length;

  const navItems: {
    id: SheetTab;
    label: string;
    subtitle: string;
    count: string;
    alertCount?: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      subtitle: 'KPI & Status consum',
      count: volvoCount > 0 ? `${volvoCount}` : '',
      icon: <LayoutDashboard className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'evolutie_soferi',
      label: 'Evoluție Șoferi',
      subtitle: 'Grafice lunare pe șofer',
      count: `${driversCount}`,
      icon: <TrendingUp className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'analiza',
      label: 'ANALIZA',
      subtitle: 'Centralizator & grafice',
      count: 'Dept.',
      icon: <BarChart3 className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'analiza2',
      label: 'analiza 2',
      subtitle: '6 tabele clasament & grafice',
      count: '6 tabele',
      icon: <FileSpreadsheet className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'volvo',
      label: 'IMPORT VOLVO',
      subtitle: '49 coloane (A–AW)',
      count: volvoCount > 0 ? `${volvoCount} rând.` : 'Gol',
      icon: <Upload className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'gits',
      label: 'GITS',
      subtitle: 'Curse brute',
      count: `${gitsCount} curse`,
      icon: <Table2 className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'camioane',
      label: 'CAMIOANE',
      subtitle: 'Normat, an & dept.',
      count: `${trucksCount}`,
      alertCount: truckIssueCount,
      icon: <Truck className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'soferi',
      label: 'SOFERI',
      subtitle: 'Departamente șoferi',
      count: `${driversCount}`,
      alertCount: driverIssueCount,
      icon: <Users className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'import',
      label: 'Import & Backup',
      subtitle: 'Excel, PC & Google Drive',
      count: '',
      icon: <Settings className="h-4 w-4 shrink-0" />,
    },
  ];

  const content = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 w-64 overflow-y-auto">
      <div className="shrink-0">
        <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2.5">
            <img
              src="/pwa-192x192.png?v=2"
              alt="Consum Flotă"
              className="h-7 w-7 rounded-md object-cover border border-slate-400/40"
            />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              CONSUM NOU
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
            aria-label="Închide meniul"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-3 py-5">
          <div className="px-2 pb-2 text-xs font-medium text-slate-500">
            Foi de calcul
          </div>
          <nav className="space-y-1" aria-label="Foi de calcul">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    onCloseMobile();
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-gradient-to-r from-slate-700 to-slate-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? 'text-slate-200' : 'text-slate-400'}>
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold leading-tight truncate">
                        {item.label}
                      </div>
                      <div
                        className={`text-xs truncate mt-0.5 ${
                          active ? 'text-slate-200/90' : 'text-slate-500'
                        }`}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.alertCount && item.alertCount > 0 ? (
                      <span
                        className={`inline-flex items-center gap-0.5 font-mono-num text-[11px] font-semibold ${
                          active ? 'text-amber-200' : 'text-amber-700'
                        }`}
                        title={`${item.alertCount} atenționări`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {item.alertCount}
                      </span>
                    ) : null}
                    {item.count ? (
                      <span
                        className={`font-mono-num text-xs whitespace-nowrap ${
                          active ? 'text-slate-200/90' : 'text-slate-400'
                        }`}
                      >
                        {item.count}
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500 space-y-3">
        <div>
          <button
            type="button"
            onClick={() => setParamsOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-left font-medium text-slate-700 hover:text-slate-900"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600" />
              <span>Parametri calcul normă</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-slate-500">
              <span>{settings.tonnageCoeff.toFixed(2)}</span>
              {paramsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </span>
          </button>

          {paramsOpen && (
            <div className="mt-2.5 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <label className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">Coef. tonaj:</span>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="3"
                  value={settings.tonnageCoeff}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      tonnageCoeff: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right font-mono-num text-[11px] font-semibold text-slate-900 focus:border-slate-600 focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">Prag (±L/100):</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="10"
                  value={settings.overLimitThreshold}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      overLimitThreshold: Math.max(0.1, Number(e.target.value) || 0.5),
                    })
                  }
                  className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right font-mono-num text-[11px] font-semibold text-slate-900 focus:border-slate-600 focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">Min KM Scor:</span>
                <input
                  type="number"
                  step="50"
                  min="0"
                  max="50000"
                  value={settings.minKmScor}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      minKmScor: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right font-mono-num text-[11px] font-semibold text-slate-900 focus:border-slate-600 focus:outline-none"
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">Min KM Top 3:</span>
                <input
                  type="number"
                  step="500"
                  min="0"
                  max="50000"
                  value={settings.minKmAnaliza2}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      minKmAnaliza2: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-right font-mono-num text-[11px] font-semibold text-slate-900 focus:border-slate-600 focus:outline-none"
                />
              </label>
              {(Math.abs(settings.tonnageCoeff - DEFAULT_SETTINGS.tonnageCoeff) >= 0.001 ||
                Math.abs(settings.overLimitThreshold - DEFAULT_SETTINGS.overLimitThreshold) >= 0.001 ||
                settings.minKmScor !== DEFAULT_SETTINGS.minKmScor ||
                settings.minKmAnaliza2 !== DEFAULT_SETTINGS.minKmAnaliza2) && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings(DEFAULT_SETTINGS)}
                  className="flex w-full items-center justify-center gap-1 rounded border border-slate-200 bg-white py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset parametri</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="border-t border-slate-100 pt-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span>Rânduri Volvo</span>
            <span className="font-mono-num font-semibold text-slate-800">{volvoCount}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Curse GITS</span>
            <span className="font-mono-num font-semibold text-slate-800">{gitsCount}</span>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-1.5">
            <label className="flex items-center justify-between cursor-pointer rounded-lg border border-slate-200 bg-slate-50 p-2 hover:bg-slate-100 transition-colors">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <ShieldCheck className={`h-4 w-4 ${security.privacyModeActive ? 'text-emerald-600' : 'text-slate-400'}`} />
                <span>Mod Fictiv (Demo)</span>
              </span>
              <input
                type="checkbox"
                checked={security.privacyModeActive || !isAuthenticated}
                onChange={(e) => onTogglePrivacyMode(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-600 cursor-pointer"
              />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onOpenSecurityModal();
                  onCloseMobile();
                }}
                className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                <span className="truncate">Setări 2FA</span>
              </button>
              <button
                type="button"
                onClick={onLockApp}
                className="flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-1.5 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Lock className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                <span className="truncate">{isAuthenticated ? 'Blochează' : 'Autentifică'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};

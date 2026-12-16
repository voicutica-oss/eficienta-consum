import React, { useState } from 'react';
import { Download, Layers, RotateCcw, Trash2, Upload } from 'lucide-react';
import { AppStorageState, PendingImportState, PendingImportTarget } from '../types/fleet';
import { AutoBackupMeta } from '../utils/idbStorage';
import { BackupSyncPanel } from './BackupSyncPanel';
import { PendingImportCard } from './PendingImportCard';

type SheetTargetKey = 'gits' | 'volvo' | 'camioane' | 'soferi';

interface ImportCenterViewProps {
  gitsCount: number;
  volvoCount: number;
  trucksCount: number;
  driversCount: number;
  gitsMessage: string;
  volvoMessage: string;
  trucksMessage: string;
  driversMessage: string;
  pendingImport: PendingImportState | null;
  onSelectFile: (target: PendingImportTarget, file: File, overrideMonthKey?: string) => void;
  onTogglePendingTarget: (target: SheetTargetKey) => void;
  onToggleTruckDiff: (plateKey: string) => void;
  onToggleDriverDiff: (driverKey: string) => void;
  onToggleDriverDiffLiquidate?: (driverKey: string) => void;
  onToggleDriverDiffExclude?: (driverKey: string) => void;
  onToggleAbsentTruck?: (plateKey: string) => void;
  onToggleAbsentDriver?: (driverKey: string) => void;
  onToggleAbsentDriverExclude?: (driverKey: string) => void;
  onBatchDiffSelect: (
    kind: 'camioane' | 'soferi',
    action: 'all' | 'none' | 'new_only'
  ) => void;
  onUpdateOverrideMonthKey?: (monthKey: string) => void;
  onConfirmImport: (mode: 'add' | 'rep') => void;
  onCancelImport: () => void;
  onUndoLastVolvo: () => void;
  onClearAllVolvo: () => void;
  onExportBothAnalize: () => void;
  realState: AppStorageState;
  pin: string;
  autoBackupMeta: AutoBackupMeta | null;
  onRunAutoBackupNow: () => Promise<void>;
  onRestoreState: (restored: AppStorageState) => void;
  onQueueImport: (target: PendingImportTarget, file: File) => void;
  onNotify: (msg: string) => void;
  pcFolderHandle: FileSystemDirectoryHandle | null;
  onPcFolderHandleChange: (handle: FileSystemDirectoryHandle | null) => void;
}

export const ImportCenterView: React.FC<ImportCenterViewProps> = ({
  gitsCount,
  volvoCount,
  trucksCount,
  driversCount,
  gitsMessage,
  volvoMessage,
  trucksMessage,
  driversMessage,
  pendingImport,
  onSelectFile,
  onTogglePendingTarget,
  onToggleTruckDiff,
  onToggleDriverDiff,
  onToggleDriverDiffLiquidate,
  onToggleDriverDiffExclude,
  onToggleAbsentTruck,
  onToggleAbsentDriver,
  onToggleAbsentDriverExclude,
  onBatchDiffSelect,
  onUpdateOverrideMonthKey,
  onConfirmImport,
  onCancelImport,
  onUndoLastVolvo,
  onClearAllVolvo,
  onExportBothAnalize,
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
  const [armClearVolvo, setArmClearVolvo] = useState(false);
  const [volvoMonth, setVolvoMonth] = useState<string>('');

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
          Import &amp; Gestionare Date
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Importă foile separat sau împreună (<span className="font-semibold text-slate-700">Foi Parcurs</span>, <span className="font-semibold text-slate-700">Telematică</span>, <span className="font-semibold text-slate-700">CAMIOANE</span>, <span className="font-semibold text-slate-700">SOFERI</span>).
        </p>
      </div>

      <PendingImportCard
        pending={pendingImport}
        counts={{
          gits: gitsCount,
          volvo: volvoCount,
          camioane: trucksCount,
          soferi: driversCount,
        }}
        onToggleTarget={onTogglePendingTarget}
        onToggleTruckDiff={onToggleTruckDiff}
        onToggleDriverDiff={onToggleDriverDiff}
        onToggleDriverDiffLiquidate={onToggleDriverDiffLiquidate}
        onToggleDriverDiffExclude={onToggleDriverDiffExclude}
        onToggleAbsentTruck={onToggleAbsentTruck}
        onToggleAbsentDriver={onToggleAbsentDriver}
        onToggleAbsentDriverExclude={onToggleAbsentDriverExclude}
        onBatchDiffSelect={onBatchDiffSelect}
        onUpdateOverrideMonthKey={onUpdateOverrideMonthKey}
        onConfirm={onConfirmImport}
        onCancel={onCancelImport}
      />

      {/* Same-File Multi-Sheet Import Box */}
      <section className="rounded-xl border border-slate-300 bg-white p-5 space-y-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 shrink-0">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Import Multi-Sheet
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Selectează un singur fișier Excel care conține oricare dintre foile denumite exact{' '}
              <span className="font-semibold text-slate-800">Foi Parcurs</span>,{' '}
              <span className="font-semibold text-slate-800">Telematică</span>,{' '}
              <span className="font-semibold text-slate-800">CAMIOANE</span> (sau <span className="font-semibold text-slate-800">MASINI</span>) și{' '}
              <span className="font-semibold text-slate-800">SOFERI</span> — le detectăm și le importăm împreună.
            </p>
          </div>
        </div>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors">
          <Upload className="h-4 w-4 text-emerald-300" />
          <span>Alege fișier Excel complet (Multi-Sheet)</span>
          <input
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectFile('multi', f);
              e.target.value = '';
            }}
          />
        </label>
      </section>

      {/* Foi Parcurs Box */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900">Foi Parcurs</h3>
          <p className="text-xs text-slate-500">
            Acceptă fișier Foi Parcurs separat sau fișier comun (+ Telematică). Acum:{' '}
            <span className="font-mono-num font-semibold text-slate-800">{gitsCount} curse</span>.
          </p>
        </div>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors">
          <Upload className="h-4 w-4 text-slate-700" />
          <span>Importă Excel / CSV Foi Parcurs</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectFile('gits', f);
              e.target.value = '';
            }}
          />
        </label>

        {gitsMessage && (
          <div className="text-xs font-medium text-emerald-700">{gitsMessage}</div>
        )}
      </section>

      {/* Telematică Box */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900">Telematică</h3>
          <p className="text-xs text-slate-500">
            Selectează luna corespunzătoare fișierului de Telematică (deoarece rapoartele telemetrice nu conțin date calendaristice de început/sfârșit). Acum:{' '}
            <span className="font-mono-num font-semibold text-slate-800">{volvoCount} rânduri</span>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">Luna import:</label>
          <select
            value={volvoMonth}
            onChange={(e) => setVolvoMonth(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-slate-500 focus:outline-none"
          >
            <option value="">Automat (coloana Q / foi / nume fișier)</option>
            <option value="2026-01">Ianuarie 2026</option>
            <option value="2026-02">Februarie 2026</option>
            <option value="2026-03">Martie 2026</option>
            <option value="2026-04">Aprilie 2026</option>
            <option value="2026-05">Mai 2026</option>
            <option value="2026-06">Iunie 2026</option>
            <option value="2026-07">Iulie 2026</option>
            <option value="2026-08">August 2026</option>
            <option value="2026-09">Septembrie 2026</option>
            <option value="2026-10">Octombrie 2026</option>
            <option value="2026-11">Noiembrie 2026</option>
            <option value="2026-12">Decembrie 2026</option>
            <option value="2025-01">Ianuarie 2025</option>
            <option value="2025-02">Februarie 2025</option>
            <option value="2025-03">Martie 2025</option>
            <option value="2025-04">Aprilie 2025</option>
            <option value="2025-05">Mai 2025</option>
            <option value="2025-06">Iunie 2025</option>
            <option value="2025-07">Iulie 2025</option>
            <option value="2025-08">August 2025</option>
            <option value="2025-09">Septembrie 2025</option>
            <option value="2025-10">Octombrie 2025</option>
            <option value="2025-11">Noiembrie 2025</option>
            <option value="2025-12">Decembrie 2025</option>
          </select>
        </div>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors">
          <Upload className="h-4 w-4 text-slate-700" />
          <span>Importă Excel / CSV Telematică</span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectFile('volvo', f, volvoMonth);
              e.target.value = '';
            }}
          />
        </label>

        {volvoMessage && (
          <div className="text-xs font-medium text-emerald-700">{volvoMessage}</div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
          <button
            type="button"
            onClick={onUndoLastVolvo}
            disabled={volvoCount === 0}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Anulează ultimul import Telematică</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!armClearVolvo) {
                setArmClearVolvo(true);
                return;
              }
              setArmClearVolvo(false);
              onClearAllVolvo();
            }}
            onBlur={() => setArmClearVolvo(false)}
            disabled={volvoCount === 0}
            className={`inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
              armClearVolvo
                ? 'border-red-300 bg-red-600 text-white hover:bg-red-700'
                : 'border-slate-200 bg-white text-red-700 hover:bg-red-50'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {armClearVolvo
                ? 'Apasă încă o dată: șterge toată Telematica'
                : 'Șterge toate datele Telematică'}
            </span>
          </button>
        </div>
      </section>

      {/* CAMIOANE & SOFERI Box */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">
            CAMIOANE &amp; SOFERI
          </h3>
          <p className="text-xs text-slate-500">
            Acum: <span className="font-mono-num font-semibold text-slate-800">{trucksCount} camioane</span> ·{' '}
            <span className="font-mono-num font-semibold text-slate-800">{driversCount} șoferi</span>.
            Dacă fișierul are atât foaia CAMIOANE/MASINI cât și SOFERI, se importă ambele odată.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors">
            <Upload className="h-4 w-4 text-slate-700" />
            <span>Importă CAMIOANE</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onSelectFile('camioane', f);
                e.target.value = '';
              }}
            />
          </label>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors">
            <Upload className="h-4 w-4 text-slate-700" />
            <span>Importă SOFERI</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onSelectFile('soferi', f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {(trucksMessage || driversMessage) && (
          <div className="space-y-1 text-xs font-medium text-emerald-700">
            {trucksMessage && <div>{trucksMessage}</div>}
            {driversMessage && <div>{driversMessage}</div>}
          </div>
        )}
      </section>

      {/* Export Quick Box */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">
            Export complet analize (Excel)
          </h3>
          <p className="text-xs text-slate-500">
            Descarcă fișierul Excel cu foile ANALIZA și analiza 2 (toate cele 6 tabele).
          </p>
        </div>
        <button
          type="button"
          onClick={onExportBothAnalize}
          disabled={volvoCount === 0}
          className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-800 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 text-emerald-300" />
          <span>Exportă ANALIZA + analiza 2</span>
        </button>
      </section>

      {/* Legendă Prescurtări & Termeni */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 space-y-3 shadow-[0_1px_3px_rgba(15,23,42,0.035)]">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-950">
            Legendă Prescurtări &amp; Termeni
          </h3>
          <p className="text-xs text-slate-500">
            Ghid rapid al abrevierilor și notațiilor utilizate în rapoarte, tabele și grafice.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="font-mono font-bold text-slate-900">FP = Foi Parcurs</div>
            <div className="text-[11px] text-slate-600">Date extrase din foile de parcurs (curse, km, litri plin/gol).</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="font-mono font-bold text-orange-700">T = Telematică</div>
            <div className="text-[11px] text-slate-600">Date telemetrice (kilometri și consum efectiv pe camioane).</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="font-mono font-bold text-emerald-700">N / Normat = Normă</div>
            <div className="text-[11px] text-slate-600">Consumul normat stabilit pe camion și tonaj pentru calculul abaterilor.</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="font-mono font-bold text-sky-700">W = Consum Gol</div>
            <div className="text-[11px] text-slate-600">Consumul la mers gol corectat cu coeficientul de tonaj.</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="font-mono font-bold text-slate-800">P = Consum Plin</div>
            <div className="text-[11px] text-slate-600">Consumul mediu în regim plin (încărcat).</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <div className="font-mono font-bold text-indigo-700">KM = Kilometri</div>
            <div className="text-[11px] text-slate-600">Distanța parcursă în curse sau pe flote (Extern, Intern, Comunitate).</div>
          </div>
        </div>
      </section>

      {/* Auto-Backup IndexedDB, Local Folder & Google Sheets */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.035)] space-y-3">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-900">
            Backup &amp; Google Sheets
          </h3>
          <p className="text-xs text-slate-500">
            Salvează datele reale local pe dispozitiv, conectează foaia Google Sheet (CONSUM NOU) cu auto-extindere rânduri &amp; Pivot și copiază scriptul Apps Script.
          </p>
        </div>
        <BackupSyncPanel
          realState={realState}
          pin={pin}
          autoBackupMeta={autoBackupMeta}
          onRunAutoBackupNow={onRunAutoBackupNow}
          onRestoreState={onRestoreState}
          onQueueImport={onQueueImport}
          onNotify={onNotify}
          pcFolderHandle={pcFolderHandle}
          onPcFolderHandleChange={onPcFolderHandleChange}
        />
      </section>
    </div>
  );
};

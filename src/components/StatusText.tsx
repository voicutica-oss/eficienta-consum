import React from 'react';
import { RowStatus } from '../types/fleet';
import { fmtRo } from '../utils/fleetEngine';

interface StatusTextProps {
  status: RowStatus;
  liters?: number | null;
  diffL100?: number | null;
}

export const StatusText: React.FC<StatusTextProps> = ({
  status,
  liters,
  diffL100,
}) => {
  const litersText =
    liters != null && Number.isFinite(liters)
      ? `${liters > 0 ? '+' : ''}${Math.round(liters).toLocaleString('ro-RO')} L`
      : diffL100 != null && Number.isFinite(diffL100)
        ? `${diffL100 > 0 ? '+' : ''}${fmtRo(diffL100, 1)} L/100`
        : null;

  const titleDetail =
    diffL100 != null && Number.isFinite(diffL100)
      ? `Diferență față de normat: ${diffL100 > 0 ? '+' : ''}${fmtRo(diffL100, 2)} L/100 km`
      : undefined;

  if (status === 'Economie') {
    return (
      <span
        title={titleDetail}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 shrink-0" aria-hidden="true" />
        <span>Economie</span>
        {litersText && (
          <span className="font-mono-num font-bold text-emerald-700">
            ({litersText})
          </span>
        )}
      </span>
    );
  }
  if (status === 'Depășire') {
    return (
      <span
        title={titleDetail}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-red-600 shrink-0" aria-hidden="true" />
        <span>Depășire</span>
        {litersText && (
          <span className="font-mono-num font-bold text-red-700">
            ({litersText})
          </span>
        )}
      </span>
    );
  }
  if (status === 'Normal') {
    return (
      <span
        title={titleDetail}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
        <span>Normal</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-300 shrink-0" aria-hidden="true" />
      <span>Fără normă</span>
    </span>
  );
};

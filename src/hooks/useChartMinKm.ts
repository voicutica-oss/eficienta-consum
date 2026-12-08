import { useEffect, useState } from 'react';

export function useChartMinKm(monthCount: number, stepPerMonth = 10000) {
  const safeMonths = Math.max(1, Math.round(monthCount) || 1);
  const autoValue = safeMonths * stepPerMonth;
  const [customValue, setCustomValue] = useState<number | null>(null);

  useEffect(() => {
    setCustomValue(null);
  }, [safeMonths, stepPerMonth]);

  const value = customValue ?? autoValue;
  const isCustom = customValue !== null && customValue !== autoValue;

  return {
    value,
    autoValue,
    monthCount: safeMonths,
    isCustom,
    setValue: (next: number) =>
      setCustomValue(Math.max(0, Math.round(Number.isFinite(next) ? next : 0))),
    reset: () => setCustomValue(null),
  };
}

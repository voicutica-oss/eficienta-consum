import { useCallback, useEffect, useRef, useState } from 'react';

export function useResizableColumns(
  storageKey: string,
  defaultWidths: Record<string, number>,
  minWidth = 30,
  maxWidth = 1000
) {
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, number>;
        if (parsed && typeof parsed === 'object') {
          const merged: Record<string, number> = { ...defaultWidths };
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'number' && Number.isFinite(v)) {
              merged[k] = Math.max(minWidth, Math.min(maxWidth, Math.round(v)));
            }
          }
          return merged;
        }
      }
    } catch {
      // ignore storage read errors
    }
    return defaultWidths;
  });

  const widthsRef = useRef(widths);
  widthsRef.current = widths;

  const persistNow = useCallback(
    (nextWidths: Record<string, number>) => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(nextWidths));
      } catch {
        // ignore quota errors
      }
    },
    [storageKey]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      persistNow(widthsRef.current);
    }, 150);
    return () => clearTimeout(t);
  }, [widths, persistNow]);

  const getWidth = useCallback(
    (colKey: string, fallback = 90) => widths[colKey] ?? defaultWidths[colKey] ?? fallback,
    [widths, defaultWidths]
  );

  const startResize = useCallback(
    (colKey: string, clientX: number, fallbackWidth = 90) => {
      const startW = widthsRef.current[colKey] ?? defaultWidths[colKey] ?? fallbackWidth;
      const startX = clientX;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent | MouseEvent) => {
        const delta = ev.clientX - startX;
        const nextW = Math.max(minWidth, Math.min(maxWidth, Math.round(startW + delta)));
        setWidths((prev) => {
          if (prev[colKey] === nextW) return prev;
          const next = { ...prev, [colKey]: nextW };
          widthsRef.current = next;
          return next;
        });
      };

      const onUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        persistNow(widthsRef.current);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [defaultWidths, minWidth, maxWidth, persistNow]
  );

  const resetWidth = useCallback(
    (colKey: string) => {
      setWidths((prev) => {
        const copy = { ...prev };
        if (defaultWidths[colKey] != null) {
          copy[colKey] = defaultWidths[colKey];
        } else {
          delete copy[colKey];
        }
        widthsRef.current = copy;
        persistNow(copy);
        return copy;
      });
    },
    [defaultWidths, persistNow]
  );

  return { widths, getWidth, startResize, resetWidth };
}

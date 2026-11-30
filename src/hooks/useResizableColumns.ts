import { useCallback, useEffect, useRef, useState } from 'react';

export function useResizableColumns(
  storageKey: string,
  defaultWidths: Record<string, number>,
  minWidth = 56,
  maxWidth = 620
) {
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, number>;
        if (parsed && typeof parsed === 'object') {
          return { ...defaultWidths, ...parsed };
        }
      }
    } catch {
      // ignore storage read errors
    }
    return defaultWidths;
  });

  const widthsRef = useRef(widths);
  widthsRef.current = widths;

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(widthsRef.current));
      } catch {
        // ignore quota errors
      }
    }, 180);
    return () => clearTimeout(t);
  }, [widths, storageKey]);

  const getWidth = useCallback(
    (colKey: string, fallback = 110) => widths[colKey] ?? defaultWidths[colKey] ?? fallback,
    [widths, defaultWidths]
  );

  const startResize = useCallback(
    (colKey: string, clientX: number, fallbackWidth = 110) => {
      const startW = widthsRef.current[colKey] ?? defaultWidths[colKey] ?? fallbackWidth;
      const startX = clientX;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent | MouseEvent) => {
        const delta = ev.clientX - startX;
        const nextW = Math.max(minWidth, Math.min(maxWidth, Math.round(startW + delta)));
        setWidths((prev) => {
          if (prev[colKey] === nextW) return prev;
          return { ...prev, [colKey]: nextW };
        });
      };

      const onUp = () => {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [defaultWidths, minWidth, maxWidth]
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
        return copy;
      });
    },
    [defaultWidths]
  );

  return { widths, getWidth, startResize, resetWidth };
}

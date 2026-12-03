import React, { useEffect, useRef, useState } from 'react';

interface DualScrollContainerProps {
  children: React.ReactNode;
  className?: string;
  maxHeightClass?: string;
}

/**
 * Provides synchronized horizontal scrollbars at BOTH the top and bottom of wide tables
 * and constrains vertical height so sticky table headers remain frozen while scrolling.
 */
export const DualScrollContainer: React.FC<DualScrollContainerProps> = ({
  children,
  className = '',
  maxHeightClass = 'max-h-[70vh]',
}) => {
  const topScrollRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<'top' | 'body' | null>(null);
  const [contentWidth, setContentWidth] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);

  useEffect(() => {
    const bodyEl = bodyScrollRef.current;
    if (!bodyEl) return;

    const updateSize = () => {
      const sw = bodyEl.scrollWidth;
      const cw = bodyEl.clientWidth;
      const nextOverflow = sw > cw + 2;
      setContentWidth((prev) => (prev === sw ? prev : sw));
      setHasOverflow((prev) => (prev === nextOverflow ? prev : nextOverflow));
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(bodyEl);
    if (bodyEl.firstElementChild) {
      ro.observe(bodyEl.firstElementChild);
    }

    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [children]);

  const handleTopScroll = () => {
    if (syncingRef.current === 'body') return;
    syncingRef.current = 'top';
    if (bodyScrollRef.current && topScrollRef.current) {
      bodyScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => {
      syncingRef.current = null;
    });
  };

  const handleBodyScroll = () => {
    if (syncingRef.current === 'top') return;
    syncingRef.current = 'body';
    if (topScrollRef.current && bodyScrollRef.current) {
      topScrollRef.current.scrollLeft = bodyScrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => {
      syncingRef.current = null;
    });
  };

  return (
    <div className={className}>
      {hasOverflow && (
        <div
          ref={topScrollRef}
          onScroll={handleTopScroll}
          className="overflow-x-auto overflow-y-hidden border-b border-slate-200 bg-slate-50/70"
          aria-label="Derulare orizontală superioară"
        >
          <div style={{ width: `${contentWidth}px`, height: '10px' }} />
        </div>
      )}
      <div
        ref={bodyScrollRef}
        onScroll={handleBodyScroll}
        className={`overflow-x-auto overflow-y-auto ${maxHeightClass}`}
      >
        {children}
      </div>
    </div>
  );
};

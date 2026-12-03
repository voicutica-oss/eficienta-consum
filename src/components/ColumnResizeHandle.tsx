import React from 'react';

interface ColumnResizeHandleProps {
  onStartResize: (clientX: number) => void;
  onReset?: () => void;
  tone?: 'light' | 'dark';
}

export const ColumnResizeHandle: React.FC<ColumnResizeHandleProps> = ({
  onStartResize,
  onReset,
  tone = 'light',
}) => {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title="Trage pentru a redimensiona coloana (dublu-clic pentru resetare)"
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onStartResize(e.clientX);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onReset?.();
      }}
      className="group/resize absolute top-0 right-0 bottom-0 z-20 w-3 cursor-col-resize select-none touch-none flex items-center justify-end pr-0.5"
    >
      <span
        className={`h-4 w-[2px] rounded-full transition-colors ${
          tone === 'dark'
            ? 'bg-slate-400/50 group-hover/resize:bg-white'
            : 'bg-slate-300/70 group-hover/resize:bg-slate-700'
        }`}
      />
    </div>
  );
};

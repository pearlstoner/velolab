import React from 'react';
import { RotateCcw } from 'lucide-react';

export interface ChartSeriesToggleItem {
  key: string;
  label: string;
  color: string;
  /** Optional subtle dashed/band indicator instead of solid dot */
  variant?: 'solid' | 'dashed' | 'band';
}

interface ChartSeriesToggleBarProps {
  items: ChartSeriesToggleItem[];
  visible: Record<string, boolean>;
  onToggle: (key: string) => void;
  onReset?: () => void;
  isCustomized?: boolean;
  className?: string;
}

export const ChartSeriesToggleBar: React.FC<ChartSeriesToggleBarProps> = ({
  items,
  visible,
  onToggle,
  onReset,
  isCustomized = false,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
      role="group"
      aria-label="Toggle chart elements"
    >
      {items.map((item) => {
        const active = Boolean(visible[item.key]);
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onToggle(item.key)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition select-none ${
              active
                ? 'border-slate-300 bg-slate-100/90 text-slate-800 shadow-2xs dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-100'
                : 'border-slate-200/70 bg-transparent text-slate-400 hover:border-slate-300 hover:text-slate-600 dark:border-slate-800 dark:text-slate-500 dark:hover:border-slate-700 dark:hover:text-slate-300'
            }`}
          >
            <span
              className={`inline-block shrink-0 transition-opacity ${
                active ? 'opacity-100' : 'opacity-30'
              } ${
                item.variant === 'band'
                  ? 'h-2.5 w-3.5 rounded-xs border'
                  : item.variant === 'dashed'
                    ? 'h-0.5 w-3 border-t-2 border-dashed'
                    : 'h-2 w-2 rounded-full'
              }`}
              style={
                item.variant === 'band'
                  ? { backgroundColor: `${item.color}33`, borderColor: item.color }
                  : item.variant === 'dashed'
                    ? { borderColor: item.color }
                    : { backgroundColor: item.color }
              }
            />
            <span className={active ? '' : 'line-through decoration-slate-400/60'}>
              {item.label}
            </span>
          </button>
        );
      })}
      {isCustomized && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          title="Restore default chart view"
        >
          <RotateCcw className="h-2.5 w-2.5" />
          Reset
        </button>
      )}
    </div>
  );
};

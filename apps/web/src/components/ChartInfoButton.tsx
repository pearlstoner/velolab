import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';

interface ChartInfoButtonProps {
  title: string;
  whatItShows: string;
  howToRead: string;
  target?: string;
}

/**
 * Compact "?" info button placed beside any chart or table header.
 * Opens an accessible popover explaining what the chart measures, how to read it,
 * and what good targets look like.
 */
export const ChartInfoButton: React.FC<ChartInfoButtonProps> = ({
  title,
  whatItShows,
  howToRead,
  target,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Explain ${title}`}
        title={`Explain ${title}`}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[11px] font-bold transition ${
          open
            ? 'border-orange-500 bg-orange-500/15 text-orange-500'
            : 'border-slate-300 bg-slate-100/80 text-slate-500 hover:border-orange-500/60 hover:text-orange-500 dark:border-slate-700 dark:bg-slate-800/90 dark:text-slate-400 dark:hover:text-orange-400'
        }`}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="absolute left-0 top-7 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:w-96"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-orange-500">
              {title}
            </h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              aria-label="Close explanation"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong className="text-slate-900 dark:text-white">What it shows: </strong>
              {whatItShows}
            </p>
            <p>
              <strong className="text-slate-900 dark:text-white">How to read it: </strong>
              {howToRead}
            </p>
            {target && (
              <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-2 text-emerald-800 dark:text-emerald-200">
                <strong>Target: </strong>
                {target}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

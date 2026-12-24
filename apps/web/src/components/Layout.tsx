import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Calendar,
  FileUp,
  HelpCircle,
  Moon,
  Ruler,
  Search,
  Sun,
  Upload,
} from 'lucide-react';
import { type DatePreset, useApp } from '../context/AppContext';
import { ImportModal } from './ImportModal';
import { MetricExplainerDrawer } from './MetricExplainerDrawer';
import { QuickFindModal } from './QuickFindModal';

const PRESETS: { key: Exclude<DatePreset, 'custom'>; label: string }[] = [
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: '90d', label: '90D' },
  { key: 'ytd', label: 'YTD' },
  { key: '1y', label: '1Y' },
  { key: 'all', label: 'All' },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const {
    units,
    toggleUnits,
    theme,
    toggleTheme,
    dateRange,
    setDatePreset,
    setCustomDateRange,
    setImportModalOpen,
    setPendingDropFiles,
  } = useApp();

  const [customOpen, setCustomOpen] = useState(false);
  const [quickFindOpen, setQuickFindOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(dateRange.startDate);
  const [draftEnd, setDraftEnd] = useState(dateRange.endDate);
  const [globalDragOver, setGlobalDragOver] = useState(false);
  const dragCounter = useRef(0);
  const customPopoverRef = useRef<HTMLDivElement | null>(null);

  // Global ⌘K / Ctrl+K shortcut for Quick-Find
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickFindOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setDraftStart(dateRange.startDate);
    setDraftEnd(dateRange.endDate);
  }, [dateRange.startDate, dateRange.endDate]);

  // Close custom date popover on outside click
  useEffect(() => {
    if (!customOpen) return;
    const onClick = (e: MouseEvent) => {
      if (customPopoverRef.current && !customPopoverRef.current.contains(e.target as Node)) {
        setCustomOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [customOpen]);

  // Global window drag-and-drop for .FIT files
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current += 1;
      setGlobalDragOver(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current = Math.max(0, dragCounter.current - 1);
      if (dragCounter.current === 0) setGlobalDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current = 0;
      setGlobalDragOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) {
        setPendingDropFiles(files);
        setImportModalOpen(true);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [setImportModalOpen, setPendingDropFiles]);

  const applyCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftEnd) return;
    setCustomDateRange(draftStart, draftEnd);
    setCustomOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand + Nav */}
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2.5">
              <svg
                width="36"
                height="36"
                viewBox="0 0 64 64"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
                className="h-9 w-9 shrink-0 rounded-xl shadow-sm shadow-slate-950/30"
              >
                <defs>
                  <linearGradient
                    id="vlNavSineGrad"
                    x1="10"
                    y1="32"
                    x2="55"
                    y2="32"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#22d3ee" />
                    <stop offset="0.52" stopColor="#f97316" />
                    <stop offset="1" stopColor="#fbbf24" />
                  </linearGradient>
                </defs>
                <rect width="64" height="64" rx="15" fill="#0f172a" />
                <rect
                  x="1.5"
                  y="1.5"
                  width="61"
                  height="61"
                  rx="13.5"
                  stroke="#334155"
                  strokeWidth="1.5"
                />
                <path
                  d="M10 21 C14 21, 18 48, 23 48 C28 48, 30 17, 35 17 C39 17, 39 46, 43 46 L55 46"
                  stroke="url(#vlNavSineGrad)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="35" cy="17" r="3.8" fill="#fbbf24" />
              </svg>
              <div>
                <div className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                  Velo<span className="text-orange-500">Lab</span>
                </div>
                <div className="-mt-0.5 text-[10px] font-medium uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  Cycling Analytics
                </div>
              </div>
            </Link>

            <nav className="flex items-center gap-1">
              {[
                { to: '/', label: 'Today', match: (p: string) => p === '/' },
                {
                  to: '/activities',
                  label: 'Log',
                  match: (p: string) =>
                    p.startsWith('/activities') ||
                    p.startsWith('/cross-training') ||
                    p.startsWith('/workouts/') ||
                    p.startsWith('/map'),
                },
                {
                  to: '/analytics',
                  label: 'Trends',
                  match: (p: string) =>
                    p.startsWith('/analytics') ||
                    p.startsWith('/chart') ||
                    p.startsWith('/compare'),
                },
                { to: '/weight', label: 'Weight', match: (p: string) => p.startsWith('/weight') },
                { to: '/profile', label: 'Profile', match: (p: string) => p.startsWith('/profile') },
              ].map((item) => {
                const active = item.match(location.pathname);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                      active
                        ? 'bg-orange-500/12 text-orange-600 dark:text-orange-400'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Quick-Find (⌘K) trigger */}
            <button
              type="button"
              onClick={() => setQuickFindOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-cyan-400"
              title="Quick-Find (⌘K / Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded border border-slate-300/80 bg-white px-1 py-0.2 text-[10px] font-bold text-slate-500 md:inline-block dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
                ⌘K
              </kbd>
            </button>

            {/* Help & Metric Glossary */}
            <Link
              to="/help"
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
                location.pathname === '/help'
                  ? 'border-cyan-500/50 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 bg-slate-100/80 text-slate-600 hover:border-cyan-500/50 hover:text-cyan-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-cyan-400'
              }`}
              title="Metric Glossary & 5-Screen Tutorial"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Help</span>
            </Link>

            {/* Date Range Bar (shown on Trends where multi-week windows belong — never cluttering Today) */}
            {(location.pathname.startsWith('/analytics') ||
              location.pathname.startsWith('/compare')) && (
              <div className="relative flex flex-wrap items-center rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900/90">
                {PRESETS.map((p) => {
                  const active = dateRange.preset === p.key;
                  return (
                    <button
                      key={p.key}
                      onClick={() => {
                        setDatePreset(p.key);
                        setCustomOpen(false);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
                <div ref={customPopoverRef} className="relative">
                  <button
                    onClick={() => setCustomOpen((o) => !o)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      dateRange.preset === 'custom'
                        ? 'bg-orange-500 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    {dateRange.preset === 'custom'
                      ? `${dateRange.startDate || 'Start'} → ${dateRange.endDate}`
                      : 'Custom'}
                  </button>

                  {customOpen && (
                    <form
                      onSubmit={applyCustomRange}
                      className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Custom Date Window
                      </div>
                      <div className="mt-3 space-y-2.5">
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Start Date
                          </span>
                          <input
                            type="date"
                            value={draftStart}
                            onChange={(e) => setDraftStart(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        </label>
                        <label className="block">
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            End Date
                          </span>
                          <input
                            type="date"
                            value={draftEnd}
                            required
                            onChange={(e) => setDraftEnd(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        </label>
                      </div>
                      <div className="mt-3 flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCustomOpen(false)}
                          className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-orange-500 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-600"
                        >
                          Apply
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            )}

            {/* Metric / Imperial Toggle */}
            <button
              onClick={toggleUnits}
              title={`Switch to ${units === 'metric' ? 'Imperial (mi, ft, lb)' : 'Metric (km, m, kg)'}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-orange-500/50 dark:hover:text-orange-400"
            >
              <Ruler className="h-3.5 w-3.5" />
              {units === 'metric' ? 'Metric' : 'Imperial'}
            </button>

            {/* Dark / Light Toggle */}
            <button
              onClick={toggleTheme}
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 transition hover:border-orange-500/50 hover:text-orange-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-orange-500/50 dark:hover:text-orange-400"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Import Button */}
            <button
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm shadow-orange-500/25 transition hover:bg-orange-600 active:scale-[0.98]"
            >
              <FileUp className="h-4 w-4" />
              Import .FIT
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">{children}</main>

      {/* Global .FIT Drop Overlay */}
      {globalDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs">
          <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-orange-500 bg-slate-900/95 px-12 py-10 text-center shadow-2xl">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-orange-500/20 text-orange-400">
              <Upload className="h-8 w-8" />
            </div>
            <div className="mt-4 text-xl font-bold text-white">
              Drop .FIT files to import
            </div>
            <div className="mt-1 text-sm text-slate-400">
              Supports single rides or bulk folders from Biketerra, Garmin, Wahoo &amp; Zwift
            </div>
          </div>
        </div>
      )}

      {/* Drawers & Modals */}
      <MetricExplainerDrawer />
      <ImportModal />
      <QuickFindModal open={quickFindOpen} onClose={() => setQuickFindOpen(false)} />
    </div>
  );
};

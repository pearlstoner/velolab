import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  Compass,
  Dumbbell,
  LineChart,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { QuickFindCategory, QuickFindItem } from '@velolab/shared';
import { api } from '../api';
import { useApp } from '../context/AppContext';

const CATEGORY_META: Record<
  QuickFindCategory,
  { label: string; icon: React.ReactNode; badgeClass: string }
> = {
  workout: {
    label: 'Workouts',
    icon: <Activity className="h-4 w-4 text-orange-500" />,
    badgeClass: 'bg-orange-500/12 text-orange-700 dark:text-orange-300',
  },
  exercise: {
    label: 'Exercises',
    icon: <Dumbbell className="h-4 w-4 text-pink-500" />,
    badgeClass: 'bg-pink-500/12 text-pink-700 dark:text-pink-300',
  },
  glossary: {
    label: 'Metrics & Glossary',
    icon: <BookOpen className="h-4 w-4 text-cyan-500" />,
    badgeClass: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
  },
  preset: {
    label: 'Chart Presets',
    icon: <LineChart className="h-4 w-4 text-emerald-500" />,
    badgeClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  },
  setting: {
    label: 'Pages & Settings',
    icon: <Settings className="h-4 w-4 text-slate-500" />,
    badgeClass: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

interface QuickFindModalProps {
  open: boolean;
  onClose: () => void;
}

export const QuickFindModal: React.FC<QuickFindModalProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const { openExplainer } = useApp();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<QuickFindItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      api
        .searchQuickFind(query)
        .then((res) => {
          if (cancelled) return;
          setItems(res.items);
          setTotal(res.total);
          setActiveIdx(0);
        })
        .catch(() => {
          if (!cancelled) setItems([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, query.trim() ? 90 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const handleSelect = (item: QuickFindItem) => {
    // Log query locally (fire-and-forget) to inform navigation & IA decisions
    api
      .logQuickFind({
        query: query.trim() || item.title,
        selectedCategory: item.category,
        selectedTitle: item.title,
        selectedPath: item.path,
        resultCount: total,
      })
      .catch(() => {});

    onClose();
    if (item.category === 'glossary' && item.path.startsWith('/help')) {
      navigate(item.path);
      return;
    }
    if (item.category === 'glossary' && item.metricKey) {
      openExplainer(item.metricKey as never, item.title, { value: null });
      return;
    }
    navigate(item.path);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((prev) => (items.length > 0 ? (prev + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((prev) =>
          items.length > 0 ? (prev - 1 + items.length) % items.length : 0
        );
      } else if (e.key === 'Enter' && items[activeIdx]) {
        e.preventDefault();
        handleSelect(items[activeIdx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items, activeIdx, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-[12vh] backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Search Input */}
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Quick-Find workouts, lifts, metrics, chart presets, or settings…"
            className="w-full bg-transparent text-sm text-slate-900 placeholder-slate-400 outline-none dark:text-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 sm:inline-block dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {loading && items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">Searching…</div>
          ) : items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              No matches for &ldquo;{query}&rdquo;. Try a ride title, exercise name, or metric (e.g.
              HRV, LT1, sleep).
            </div>
          ) : (
            <ul className="space-y-0.5">
              {items.map((item, idx) => {
                const meta = CATEGORY_META[item.category];
                const isActive = idx === activeIdx;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => handleSelect(item)}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                        isActive
                          ? 'bg-cyan-500/12 text-slate-900 dark:bg-cyan-500/15 dark:text-white'
                          : 'text-slate-700 hover:bg-slate-100/80 dark:text-slate-200 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0">{meta.icon}</span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold">{item.title}</div>
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        {item.badge ?? meta.label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200/80 bg-slate-50/70 px-4 py-2 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Compass className="h-3 w-3 text-cyan-500" />
            ↑↓ navigate · Enter open · Queries logged locally in Profile
          </span>
          <span>{total} matches</span>
        </div>
      </div>
    </div>
  );
};

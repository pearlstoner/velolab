import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { MetricExplainerContext, MetricKey, UnitSystem } from '@velolab/shared';

export type ThemeMode = 'dark' | 'light';
export type DatePreset = '7d' | '30d' | '90d' | 'ytd' | '1y' | 'all' | 'custom';

export interface DateRangeState {
  preset: DatePreset;
  startDate: string; // '' for 'all'
  endDate: string; // YYYY-MM-DD
}

export interface ActiveExplainer {
  key: MetricKey;
  displayValue: string;
  context: MetricExplainerContext;
}

interface AppContextValue {
  units: UnitSystem;
  setUnits: (u: UnitSystem) => void;
  toggleUnits: () => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  dateRange: DateRangeState;
  setDatePreset: (preset: Exclude<DatePreset, 'custom'>) => void;
  setCustomDateRange: (startDate: string, endDate: string) => void;
  dataVersion: number;
  refreshData: () => void;
  activeExplainer: ActiveExplainer | null;
  openExplainer: (key: MetricKey, displayValue: string, context: MetricExplainerContext) => void;
  closeExplainer: () => void;
  importModalOpen: boolean;
  setImportModalOpen: (open: boolean) => void;
  pendingDropFiles: File[];
  setPendingDropFiles: (files: File[]) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function computePresetRange(preset: Exclude<DatePreset, 'custom'>): DateRangeState {
  const endDate = todayIso();
  switch (preset) {
    case '7d':
      return { preset, startDate: daysAgoIso(7), endDate };
    case '30d':
      return { preset, startDate: daysAgoIso(30), endDate };
    case '90d':
      return { preset, startDate: daysAgoIso(90), endDate };
    case 'ytd':
      return { preset, startDate: `${endDate.slice(0, 4)}-01-01`, endDate };
    case '1y':
      return { preset, startDate: daysAgoIso(365), endDate };
    case 'all':
      return { preset, startDate: '', endDate };
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [units, setUnitsState] = useState<UnitSystem>(() => {
    const saved = localStorage.getItem('velolab:units');
    return saved === 'imperial' ? 'imperial' : 'metric';
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('velolab:theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [dateRange, setDateRange] = useState<DateRangeState>(() => computePresetRange('90d'));
  const [dataVersion, setDataVersion] = useState(0);
  const [activeExplainer, setActiveExplainer] = useState<ActiveExplainer | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [pendingDropFiles, setPendingDropFiles] = useState<File[]>([]);

  useEffect(() => {
    localStorage.setItem('velolab:units', units);
  }, [units]);

  useEffect(() => {
    localStorage.setItem('velolab:theme', theme);
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const setUnits = useCallback((u: UnitSystem) => setUnitsState(u), []);
  const toggleUnits = useCallback(
    () => setUnitsState((prev) => (prev === 'metric' ? 'imperial' : 'metric')),
    []
  );
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')),
    []
  );

  const setDatePreset = useCallback((preset: Exclude<DatePreset, 'custom'>) => {
    setDateRange(computePresetRange(preset));
  }, []);

  const setCustomDateRange = useCallback((startDate: string, endDate: string) => {
    setDateRange({ preset: 'custom', startDate, endDate });
  }, []);

  const refreshData = useCallback(() => setDataVersion((v) => v + 1), []);

  const openExplainer = useCallback(
    (key: MetricKey, displayValue: string, context: MetricExplainerContext) => {
      setActiveExplainer({ key, displayValue, context });
    },
    []
  );

  const closeExplainer = useCallback(() => setActiveExplainer(null), []);

  return (
    <AppContext.Provider
      value={{
        units,
        setUnits,
        toggleUnits,
        theme,
        toggleTheme,
        dateRange,
        setDatePreset,
        setCustomDateRange,
        dataVersion,
        refreshData,
        activeExplainer,
        openExplainer,
        closeExplainer,
        importModalOpen,
        setImportModalOpen,
        pendingDropFiles,
        setPendingDropFiles,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

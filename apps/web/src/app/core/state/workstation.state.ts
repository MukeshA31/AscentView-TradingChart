import { Injectable, signal, computed } from '@angular/core';
import { ThemeId, THEME_LIST, getThemeDefinition, isValidThemeId } from './theme.registry';

export type { ThemeId };

export interface IInstrument {
  symbol: string;
  name: string;
  exchange: string;
  assetType: string;
  currency: string;
}

export type Timeframe = '1m' | '3m' | '5m' | '10m' | '15m' | '30m' | '1h' | '2h' | '3h' | '4h' | 'D' | 'W';
export type ChartType = 'candles' | 'ohlc' | 'bars' | 'line' | 'area' | 'baseline' | 'heikin_ashi'
  | 'footprint-bid' | 'footprint-delta' | 'footprint-volume';
export type ActiveDockTab = 'watchlist' | 'alerts' | 'overview' | 'calendar' | 'ai-assistant' | 'trading-brain' | 'news' | 'object-tree' | null;

@Injectable({
  providedIn: 'root'
})
export class WorkstationStateService {
  // Active Instrument & Timeframe
  readonly activeSymbol = signal<string>(this.loadInitialString('ascentview.symbol', 'NSE:RELIANCE'));
  readonly activeTimeframe = signal<Timeframe>(this.loadInitialString('ascentview.timeframe', 'D') as Timeframe);
  readonly activeChartType = signal<ChartType>('candles');

  // Drawing Tool State
  readonly activeDrawingTool = signal<string | null>(null);

  // Layout & Dock State
  readonly layoutGrid = signal<string>('1x1');
  readonly activeDockTab = signal<ActiveDockTab>(null);
  readonly theme = signal<ThemeId>(this.loadInitialTheme());
  readonly themes = THEME_LIST;
  readonly isDarkTheme = computed(() => getThemeDefinition(this.theme()).isDark);
  readonly isIndicatorModalOpen = signal<boolean>(false);

  constructor() {
    this.applyThemeToDom(this.theme());
  }

  private loadInitialString(key: string, fallback: string): string {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(key);
      if (val) return val;
    }
    return fallback;
  }

  private loadInitialTheme(): ThemeId {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('ascentview.theme');
      if (isValidThemeId(saved)) return saved;
    }
    return 'light';
  }

  private applyThemeToDom(id: ThemeId): void {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.setAttribute('data-theme', id);
      root.classList.toggle('dark', getThemeDefinition(id).isDark);
    }
  }

  // Computed status
  readonly isHandActive = computed(() => this.activeDrawingTool() === 'hand');
  readonly isDrawingActive = computed(() => {
    const tool = this.activeDrawingTool();
    return tool !== null && tool !== 'cursor' && tool !== 'hand';
  });

  setSymbol(symbol: string): void {
    this.activeSymbol.set(symbol);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('ascentview.symbol', symbol);
    }
  }

  setTimeframe(tf: Timeframe): void {
    this.activeTimeframe.set(tf);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('ascentview.timeframe', tf);
    }
  }

  setChartType(type: ChartType): void {
    this.activeChartType.set(type);
  }

  selectDrawingTool(toolId: string | null): void {
    this.activeDrawingTool.set(this.activeDrawingTool() === toolId ? null : toolId);
  }

  toggleDockTab(tab: ActiveDockTab): void {
    this.activeDockTab.set(this.activeDockTab() === tab ? null : tab);
  }

  setTheme(id: ThemeId): void {
    this.theme.set(id);
    this.applyThemeToDom(id);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('ascentview.theme', id);
    }
  }

  toggleTheme(): void {
    const nextTheme: ThemeId = this.isDarkTheme() ? 'light' : 'dark';
    this.setTheme(nextTheme);
  }
}

import { Injectable, signal, computed, inject, OnDestroy } from '@angular/core';
import { 
  IWatchlist, 
  IWatchlistItem, 
  INormalizedInstrument, 
  WatchlistSortField, 
  SortDirection, 
  IWatchlistColumnSettings, 
  DEFAULT_COLUMN_SETTINGS 
} from '../models/watchlist.models';
import { InstrumentSearchService } from './instrument-search.service';
import { ChartMarketDataService } from '../../chart/services/chart-market-data.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { MultiChartWorkspaceService } from '../../chart/multi-chart/services/multi-chart-workspace.service';
import { Subscription } from 'rxjs';

const WATCHLISTS_STORAGE_KEY = 'ascentview_watchlists_v1';
const ACTIVE_WATCHLIST_KEY = 'ascentview_active_watchlist_id_v1';
const COLUMN_SETTINGS_KEY = 'ascentview_watchlist_columns_v1';

@Injectable({
  providedIn: 'root'
})
export class WatchlistStateService implements OnDestroy {
  private readonly searchService = inject(InstrumentSearchService);
  private readonly marketData = inject(ChartMarketDataService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly multiChart = inject(MultiChartWorkspaceService);

  readonly watchlists = signal<IWatchlist[]>([]);
  readonly activeWatchlistId = signal<string>('wl-main');
  readonly filterQuery = signal<string>('');
  readonly sortField = signal<WatchlistSortField>('symbol');
  readonly sortDir = signal<SortDirection>('none');
  readonly columnSettings = signal<IWatchlistColumnSettings>(DEFAULT_COLUMN_SETTINGS);

  // Symbol to Live Quote mapping
  readonly liveQuotes = signal<Map<string, IWatchlistItem>>(new Map());

  private tickSub?: Subscription;
  private quoteSub?: Subscription;
  private quotesPollTimer?: ReturnType<typeof setInterval>;

  readonly activeWatchlist = computed(() => {
    const all = this.watchlists();
    const id = this.activeWatchlistId();
    return all.find(w => w.id === id) || all[0];
  });

  readonly displayItems = computed(() => {
    const wl = this.activeWatchlist();
    if (!wl) return [];

    const quotes = this.liveQuotes();
    const query = this.filterQuery().toLowerCase().trim();
    const field = this.sortField();
    const dir = this.sortDir();

    let items: IWatchlistItem[] = wl.symbols.map(sym => {
      const live = quotes.get(sym);
      if (live) return live;
      return {
        symbol: sym,
        name: sym.split(':')[1] || sym,
        exchange: sym.split(':')[0] || 'NSE',
        assetType: 'stock',
        price: 2500,
        change: 0,
        changePercent: 0,
        high: 2550,
        low: 2480,
        volume: 50000,
        updatedAt: Date.now(),
        isFavorite: this.searchService.isFavorite(sym)
      };
    });

    // Filter
    if (query) {
      items = items.filter(i => 
        i.symbol.toLowerCase().includes(query) || 
        i.name.toLowerCase().includes(query)
      );
    }

    // Sort
    if (dir !== 'none') {
      items = [...items].sort((a, b) => {
        let valA: any = a[field];
        let valB: any = b[field];
        if (typeof valA === 'string') {
          return dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        return dir === 'asc' ? valA - valB : valB - valA;
      });
    }

    return items;
  });

  constructor() {
    this.loadFromStorage();
    this.initMockWatchlistQuotes();
    this.startLiveTickUpdates();
  }

  ngOnDestroy(): void {
    this.tickSub?.unsubscribe();
    this.quoteSub?.unsubscribe();
    if (this.quotesPollTimer) {
      clearInterval(this.quotesPollTimer);
      this.quotesPollTimer = undefined;
    }
  }

  selectSymbol(symbol: string): void {
    this.workstation.setSymbol(symbol);
    const activePaneId = this.multiChart.activeLayout().activePaneId;
    this.multiChart.updatePaneConfig(activePaneId, { symbol });
  }

  createWatchlist(name: string): void {
    const newWl: IWatchlist = {
      id: 'wl-' + Math.random().toString(36).substring(2, 9),
      name: name.trim() || 'New Watchlist',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      symbols: ['NSE:RELIANCE', 'NSE:TCS', 'NSE:INFY']
    };
    this.watchlists.update(wls => [...wls, newWl]);
    this.activeWatchlistId.set(newWl.id);
    this.saveToStorage();
  }

  renameWatchlist(id: string, newName: string): void {
    this.watchlists.update(wls => 
      wls.map(w => w.id === id ? { ...w, name: newName.trim(), updatedAt: Date.now() } : w)
    );
    this.saveToStorage();
  }

  deleteWatchlist(id: string): void {
    const list = this.watchlists().filter(w => w.id !== id);
    if (list.length === 0) return; // Keep at least one
    this.watchlists.set(list);
    if (this.activeWatchlistId() === id) {
      this.activeWatchlistId.set(list[0].id);
    }
    this.saveToStorage();
  }

  duplicateWatchlist(id: string): void {
    const target = this.watchlists().find(w => w.id === id);
    if (!target) return;
    const dup: IWatchlist = {
      id: 'wl-' + Math.random().toString(36).substring(2, 9),
      name: `${target.name} (Copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      symbols: [...target.symbols]
    };
    this.watchlists.update(wls => [...wls, dup]);
    this.activeWatchlistId.set(dup.id);
    this.saveToStorage();
  }

  addSymbol(symbol: string): void {
    const current = this.activeWatchlist();
    if (!current || current.symbols.includes(symbol)) return;

    const updatedSymbols = [...current.symbols, symbol];
    this.watchlists.update(wls => 
      wls.map(w => w.id === current.id ? { ...w, symbols: updatedSymbols, updatedAt: Date.now() } : w)
    );
    this.saveToStorage();
  }

  removeSymbol(symbol: string): void {
    const current = this.activeWatchlist();
    if (!current) return;

    const updatedSymbols = current.symbols.filter(s => s !== symbol);
    this.watchlists.update(wls => 
      wls.map(w => w.id === current.id ? { ...w, symbols: updatedSymbols, updatedAt: Date.now() } : w)
    );
    this.saveToStorage();
  }

  reorderSymbols(fromIdx: number, toIdx: number): void {
    const current = this.activeWatchlist();
    if (!current) return;

    const arr = [...current.symbols];
    const [moved] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, moved);

    this.watchlists.update(wls => 
      wls.map(w => w.id === current.id ? { ...w, symbols: arr, updatedAt: Date.now() } : w)
    );
    this.saveToStorage();
  }

  setSorting(field: WatchlistSortField): void {
    if (this.sortField() === field) {
      if (this.sortDir() === 'asc') this.sortDir.set('desc');
      else if (this.sortDir() === 'desc') this.sortDir.set('none');
      else this.sortDir.set('asc');
    } else {
      this.sortField.set(field);
      this.sortDir.set('desc');
    }
  }

  private initMockWatchlistQuotes(): void {
    const initialMap = new Map<string, IWatchlistItem>();
    const defaults: Partial<IWatchlistItem>[] = [
      { symbol: 'NSE:RELIANCE', name: 'Reliance Industries', price: 1370.60, change: -3.30, changePercent: -0.24, volume: 1420500 },
      { symbol: 'NSE:TCS', name: 'Tata Consultancy Services', price: 2576.20, change: 58.90, changePercent: 2.34, volume: 832000 },
      { symbol: 'NSE:INFY', name: 'Infosys Ltd', price: 1159.90, change: 29.90, changePercent: 2.65, volume: 2190000 },
      { symbol: 'NSE:NIFTY', name: 'NIFTY 50 Index', price: 25882.05, change: 62.80, changePercent: 0.24, volume: 18500000 },
      { symbol: 'NSE:BANKNIFTY', name: 'NIFTY Bank', price: 64291.60, change: 588.35, changePercent: 0.92, volume: 9400000 },
      { symbol: 'NSE:HDFCBANK', name: 'HDFC Bank Ltd', price: 866.10, change: 19.90, changePercent: 2.35, volume: 4320000 },
      { symbol: 'NASDAQ:AAPL', name: 'Apple Inc.', price: 354.00, change: 11.44, changePercent: 3.34, volume: 28400000 },
      { symbol: 'BINANCE:BTCUSDT', name: 'Bitcoin', price: 60418.42, change: 340.00, changePercent: 0.56, volume: 54100 }
    ];

    defaults.forEach(d => {
      initialMap.set(d.symbol!, {
        symbol: d.symbol!,
        name: d.name!,
        exchange: d.symbol!.split(':')[0],
        assetType: 'stock',
        price: d.price!,
        change: d.change!,
        changePercent: d.changePercent!,
        high: d.price! * 1.01,
        low: d.price! * 0.99,
        volume: d.volume!,
        updatedAt: Date.now()
      });
    });

    this.liveQuotes.set(initialMap);
  }

  private startLiveTickUpdates(): void {
    // 1. Sync Watchlist quotes directly from backend live quote feed (/api/v1/market/quotes)
    const fetchQuotes = () => {
      this.quoteSub?.unsubscribe();
      this.quoteSub = this.marketData.getLiveQuotes().subscribe({
        next: (quotes) => {
          if (!Array.isArray(quotes) || quotes.length === 0) return;
          const map = new Map(this.liveQuotes());
          for (const q of quotes) {
            const existing = map.get(q.symbol);
            map.set(q.symbol, {
              symbol: q.symbol,
              name: existing?.name || q.symbol.split(':')[1] || q.symbol,
              exchange: existing?.exchange || q.symbol.split(':')[0] || 'NSE',
              assetType: existing?.assetType || 'stock',
              price: q.price,
              change: q.change,
              changePercent: q.changePercent,
              high: q.high,
              low: q.low,
              volume: q.volume,
              updatedAt: q.updatedAt || Date.now(),
              isFavorite: existing?.isFavorite ?? this.searchService.isFavorite(q.symbol)
            });
          }
          this.liveQuotes.set(map);
        },
        error: () => {
          // Retain last known quotes gracefully when offline
        }
      });
    };

    fetchQuotes();
    this.quotesPollTimer = setInterval(fetchQuotes, 5000);

    // 2. Keep active chart symbol's watchlist row locked in sync with real-time WebSocket ticks
    this.tickSub = this.marketData.liveTicks$.subscribe((tick) => {
      const sym = tick.symbol.toUpperCase();
      const map = new Map(this.liveQuotes());
      const existing = map.get(sym);
      if (!existing) return;
      const newPrice = tick.candle.close;
      const prevClose = existing.price - existing.change;
      const newChange = Math.round((newPrice - prevClose) * 100) / 100;
      const newPct = prevClose > 0 ? Math.round(((newChange / prevClose) * 100) * 100) / 100 : existing.changePercent;
      map.set(sym, {
        ...existing,
        price: newPrice,
        change: newChange,
        changePercent: newPct,
        updatedAt: tick.candle.timestamp || Date.now()
      });
      this.liveQuotes.set(map);
    });
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(WATCHLISTS_STORAGE_KEY, JSON.stringify(this.watchlists()));
      localStorage.setItem(ACTIVE_WATCHLIST_KEY, this.activeWatchlistId());
      localStorage.setItem(COLUMN_SETTINGS_KEY, JSON.stringify(this.columnSettings()));
    } catch (e) {
      console.warn('Error saving watchlist to storage', e);
    }
  }

  private loadFromStorage(): void {
    try {
      const data = localStorage.getItem(WATCHLISTS_STORAGE_KEY);
      const activeId = localStorage.getItem(ACTIVE_WATCHLIST_KEY);
      const cols = localStorage.getItem(COLUMN_SETTINGS_KEY);

      if (cols) this.columnSettings.set(JSON.parse(cols));

      if (data) {
        const parsed: IWatchlist[] = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.watchlists.set(parsed);
          this.activeWatchlistId.set(activeId || parsed[0].id);
          return;
        }
      }
    } catch (e) {
      console.warn('Error loading watchlist from storage', e);
    }

    // Default Watchlists
    const defaultWls: IWatchlist[] = [
      {
        id: 'wl-main',
        name: 'Main Watchlist',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        symbols: [
          'NSE:RELIANCE',
          'NSE:TCS',
          'NSE:INFY',
          'NSE:NIFTY',
          'NSE:BANKNIFTY',
          'NSE:HDFCBANK',
          'NASDAQ:AAPL',
          'BINANCE:BTCUSDT'
        ]
      },
      {
        id: 'wl-crypto',
        name: 'Crypto & US Tech',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        symbols: [
          'BINANCE:BTCUSDT',
          'NASDAQ:AAPL',
          'NSE:RELIANCE'
        ]
      }
    ];

    this.watchlists.set(defaultWls);
    this.activeWatchlistId.set('wl-main');
  }
}

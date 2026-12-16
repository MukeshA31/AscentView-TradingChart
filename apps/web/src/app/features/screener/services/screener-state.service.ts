import { Injectable, signal, computed, inject } from '@angular/core';
import { 
  IScreenerMetricData, 
  IScreenerFilterRule, 
  IScreenerPreset, 
  IScreenerResult,
  FilterOperator 
} from '../models/screener.models';
import { SCREENER_PRESETS, SCREENER_FILTER_DEFINITIONS } from '../engine/screener-registry';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { WatchlistStateService } from '../../watchlist/services/watchlist-state.service';

const SAVED_SCREENERS_KEY = 'ascentview_saved_screeners_v1';

// Base universe metrics
const MOCK_SCREENER_UNIVERSE: IScreenerMetricData[] = [
  {
    id: 'nse-reliance',
    symbol: 'NSE:RELIANCE',
    ticker: 'RELIANCE',
    name: 'Reliance Industries Ltd',
    exchange: 'NSE',
    market: 'India Equity',
    assetType: 'stock',
    currency: 'INR',
    price: 2954.40,
    change: 36.50,
    changePercent: 1.25,
    volume: 1420500,
    avgVolume: 1100000,
    relativeVolume: 1.29,
    marketCap: 1998500,
    peRatio: 28.4,
    eps: 104.0,
    dividendYield: 0.35,
    rsi: 62.4,
    sma20: 2885.10,
    sma50: 2820.40,
    priceVsSma20Percent: 2.40,
    priceVsSma50Percent: 4.75,
    sector: 'Energy & Petrochemicals'
  },
  {
    id: 'nse-tcs',
    symbol: 'NSE:TCS',
    ticker: 'TCS',
    name: 'Tata Consultancy Services',
    exchange: 'NSE',
    market: 'India Equity',
    assetType: 'stock',
    currency: 'INR',
    price: 4210.80,
    change: -19.20,
    changePercent: -0.45,
    volume: 832000,
    avgVolume: 920000,
    relativeVolume: 0.90,
    marketCap: 1523000,
    peRatio: 31.2,
    eps: 135.0,
    dividendYield: 1.20,
    rsi: 48.6,
    sma20: 4235.00,
    sma50: 4180.50,
    priceVsSma20Percent: -0.57,
    priceVsSma50Percent: 0.72,
    sector: 'Information Technology'
  },
  {
    id: 'nse-infy',
    symbol: 'NSE:INFY',
    ticker: 'INFY',
    name: 'Infosys Limited',
    exchange: 'NSE',
    market: 'India Equity',
    assetType: 'stock',
    currency: 'INR',
    price: 1890.15,
    change: 16.10,
    changePercent: 0.85,
    volume: 2190000,
    avgVolume: 1450000,
    relativeVolume: 1.51,
    marketCap: 785000,
    peRatio: 29.5,
    eps: 64.1,
    dividendYield: 2.10,
    rsi: 58.9,
    sma20: 1845.20,
    sma50: 1790.00,
    priceVsSma20Percent: 2.43,
    priceVsSma50Percent: 5.59,
    sector: 'Information Technology'
  },
  {
    id: 'nse-hdfcbank',
    symbol: 'NSE:HDFCBANK',
    ticker: 'HDFCBANK',
    name: 'HDFC Bank Ltd',
    exchange: 'NSE',
    market: 'India Equity',
    assetType: 'stock',
    currency: 'INR',
    price: 1742.30,
    change: 14.80,
    changePercent: 0.86,
    volume: 4320000,
    avgVolume: 3800000,
    relativeVolume: 1.14,
    marketCap: 1324000,
    peRatio: 19.8,
    eps: 88.0,
    dividendYield: 1.12,
    rsi: 61.2,
    sma20: 1715.00,
    sma50: 1680.00,
    priceVsSma20Percent: 1.59,
    priceVsSma50Percent: 3.71,
    sector: 'Banking & Financial Services'
  },
  {
    id: 'nse-icicibank',
    symbol: 'NSE:ICICIBANK',
    ticker: 'ICICIBANK',
    name: 'ICICI Bank Ltd',
    exchange: 'NSE',
    market: 'India Equity',
    assetType: 'stock',
    currency: 'INR',
    price: 1264.50,
    change: -5.40,
    changePercent: -0.42,
    volume: 3100000,
    avgVolume: 3200000,
    relativeVolume: 0.97,
    marketCap: 889000,
    peRatio: 18.2,
    eps: 69.5,
    dividendYield: 0.85,
    rsi: 44.5,
    sma20: 1278.00,
    sma50: 1245.00,
    priceVsSma20Percent: -1.05,
    priceVsSma50Percent: 1.56,
    sector: 'Banking & Financial Services'
  },
  {
    id: 'nse-tataelxsi',
    symbol: 'NSE:TATAELXSI',
    ticker: 'TATAELXSI',
    name: 'Tata Elxsi Ltd',
    exchange: 'NSE',
    market: 'India Equity',
    assetType: 'stock',
    currency: 'INR',
    price: 6850.00,
    change: -145.00,
    changePercent: -2.07,
    volume: 185000,
    avgVolume: 110000,
    relativeVolume: 1.68,
    marketCap: 42600,
    peRatio: 52.8,
    eps: 129.7,
    dividendYield: 1.05,
    rsi: 28.5, // Oversold
    sma20: 7120.00,
    sma50: 7350.00,
    priceVsSma20Percent: -3.79,
    priceVsSma50Percent: -6.80,
    sector: 'Design & Engineering Tech'
  },
  {
    id: 'nasdaq-aapl',
    symbol: 'NASDAQ:AAPL',
    ticker: 'AAPL',
    name: 'Apple Inc.',
    exchange: 'NASDAQ',
    market: 'US Tech',
    assetType: 'stock',
    currency: 'USD',
    price: 228.40,
    change: 4.10,
    changePercent: 1.82,
    volume: 28400000,
    avgVolume: 19500000,
    relativeVolume: 1.45,
    marketCap: 3480000,
    peRatio: 34.2,
    eps: 6.68,
    dividendYield: 0.44,
    rsi: 68.2,
    sma20: 221.50,
    sma50: 216.00,
    priceVsSma20Percent: 3.11,
    priceVsSma50Percent: 5.74,
    sector: 'Consumer Electronics'
  },
  {
    id: 'nasdaq-nvda',
    symbol: 'NASDAQ:NVDA',
    ticker: 'NVDA',
    name: 'NVIDIA Corporation',
    exchange: 'NASDAQ',
    market: 'US Tech',
    assetType: 'stock',
    currency: 'USD',
    price: 138.80,
    change: 5.30,
    changePercent: 3.97,
    volume: 54100000,
    avgVolume: 32000000,
    relativeVolume: 1.69,
    marketCap: 3420000,
    peRatio: 48.6,
    eps: 2.85,
    dividendYield: 0.03,
    rsi: 71.5, // Overbought
    sma20: 129.40,
    sma50: 121.80,
    priceVsSma20Percent: 7.26,
    priceVsSma50Percent: 13.95,
    sector: 'Semiconductors'
  },
  {
    id: 'binance-btcusdt',
    symbol: 'BINANCE:BTCUSDT',
    ticker: 'BTCUSDT',
    name: 'Bitcoin / TetherUS',
    exchange: 'BINANCE',
    market: 'Crypto Spot',
    assetType: 'crypto',
    currency: 'USDT',
    price: 95400.00,
    change: 1320.00,
    changePercent: 1.40,
    volume: 54100,
    avgVolume: 42000,
    relativeVolume: 1.28,
    marketCap: 1880000,
    peRatio: 0,
    eps: 0,
    dividendYield: 0,
    rsi: 66.8,
    sma20: 91800.00,
    sma50: 84500.00,
    priceVsSma20Percent: 3.92,
    priceVsSma50Percent: 12.89,
    sector: 'Digital Currency'
  }
];

@Injectable({
  providedIn: 'root'
})
export class ScreenerStateService {
  private readonly workstation = inject(WorkstationStateService);
  private readonly watchlistState = inject(WatchlistStateService);

  readonly universe = signal<IScreenerMetricData[]>(MOCK_SCREENER_UNIVERSE);
  readonly rules = signal<IScreenerFilterRule[]>([]);
  readonly conjunction = signal<'AND' | 'OR'>('AND');
  readonly sortBy = signal<string>('relativeVolume');
  readonly sortDir = signal<'asc' | 'desc'>('desc');
  readonly searchFilter = signal<string>('');
  readonly page = signal<number>(1);
  readonly pageSize = signal<number>(10);

  readonly savedScreeners = signal<IScreenerPreset[]>([]);

  readonly definitions = SCREENER_FILTER_DEFINITIONS;
  readonly presets = SCREENER_PRESETS;

  readonly results = computed<IScreenerResult>(() => {
    let items = [...this.universe()];
    const activeRules = this.rules();
    const conj = this.conjunction();
    const search = this.searchFilter().toLowerCase().trim();
    const field = this.sortBy();
    const dir = this.sortDir();
    const p = this.page();
    const size = this.pageSize();

    // 1. Apply Search Query
    if (search) {
      items = items.filter(i => 
        i.symbol.toLowerCase().includes(search) || 
        i.name.toLowerCase().includes(search) ||
        i.sector.toLowerCase().includes(search)
      );
    }

    // 2. Apply Screener Filter Rules
    if (activeRules.length > 0) {
      items = items.filter(item => {
        if (conj === 'AND') {
          return activeRules.every(rule => this.evaluateRule(item, rule));
        } else {
          return activeRules.some(rule => this.evaluateRule(item, rule));
        }
      });
    }

    // 3. Sort
    items.sort((a: any, b: any) => {
      const valA = a[field];
      const valB = b[field];
      if (typeof valA === 'string') {
        return dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }
      return dir === 'asc' ? valA - valB : valB - valA;
    });

    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / size));
    const paginated = items.slice((p - 1) * size, p * size);

    return {
      items: paginated,
      total,
      page: p,
      pageSize: size,
      totalPages
    };
  });

  constructor() {
    this.loadSavedScreeners();
  }

  evaluateRule(item: IScreenerMetricData, rule: IScreenerFilterRule): boolean {
    const val = (item as any)[rule.field];
    const target = rule.value;

    switch (rule.operator) {
      case 'gt': return val > target;
      case 'gte': return val >= target;
      case 'lt': return val < target;
      case 'lte': return val <= target;
      case 'eq': return String(val).toLowerCase() === String(target).toLowerCase();
      case 'between': return val >= target && val <= (rule.value2 ?? target);
      case 'above_sma20': return item.price > item.sma20;
      case 'below_sma20': return item.price < item.sma20;
      case 'above_sma50': return item.price > item.sma50;
      case 'below_sma50': return item.price < item.sma50;
      case 'rsi_oversold': return item.rsi < 30;
      case 'rsi_overbought': return item.rsi > 70;
      default: return true;
    }
  }

  addFilterRule(field = 'changePercent', operator: FilterOperator = 'gt', value = 0): void {
    const newRule: IScreenerFilterRule = {
      id: 'rule-' + Math.random().toString(36).substring(2, 7),
      field,
      operator,
      value
    };
    this.rules.update(rs => [...rs, newRule]);
    this.page.set(1);
  }

  removeFilterRule(id: string): void {
    this.rules.update(rs => rs.filter(r => r.id !== id));
    this.page.set(1);
  }

  updateFilterRule(id: string, partial: Partial<IScreenerFilterRule>): void {
    this.rules.update(rs => rs.map(r => r.id === id ? { ...r, ...partial } : r));
    this.page.set(1);
  }

  clearRules(): void {
    this.rules.set([]);
    this.page.set(1);
  }

  applyPreset(preset: IScreenerPreset): void {
    this.rules.set([...preset.rules]);
    this.page.set(1);
  }

  setSorting(field: string): void {
    if (this.sortBy() === field) {
      this.sortDir.update(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortBy.set(field);
      this.sortDir.set('desc');
    }
  }

  saveCurrentScreener(name: string): void {
    const preset: IScreenerPreset = {
      id: 'sc-' + Math.random().toString(36).substring(2, 8),
      name: name.trim(),
      description: `Custom screener with ${this.rules().length} rules (${this.conjunction()})`,
      rules: [...this.rules()]
    };
    this.savedScreeners.update(scs => [...scs, preset]);
    this.persistScreeners();
  }

  deleteSavedScreener(id: string): void {
    this.savedScreeners.update(scs => scs.filter(s => s.id !== id));
    this.persistScreeners();
  }

  openChartForSymbol(symbol: string): void {
    this.watchlistState.selectSymbol(symbol);
  }

  addToWatchlist(symbol: string): void {
    this.watchlistState.addSymbol(symbol);
  }

  private persistScreeners(): void {
    try {
      localStorage.setItem(SAVED_SCREENERS_KEY, JSON.stringify(this.savedScreeners()));
    } catch (e) {
      console.warn('Failed to save screeners to localStorage', e);
    }
  }

  private loadSavedScreeners(): void {
    try {
      const data = localStorage.getItem(SAVED_SCREENERS_KEY);
      if (data) {
        this.savedScreeners.set(JSON.parse(data));
      }
    } catch (e) {
      console.warn('Failed to load saved screeners', e);
    }
  }
}

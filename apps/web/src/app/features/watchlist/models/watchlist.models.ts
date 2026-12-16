export type AssetCategory =
  | 'stock'
  | 'fund'
  | 'futures'
  | 'forex'
  | 'crypto'
  | 'index'
  | 'bond'
  | 'options'
  | 'commodity';

export interface INormalizedInstrument {
  id: string;
  symbol: string;               // e.g. 'NSE:RELIANCE'
  ticker: string;               // e.g. 'RELIANCE'
  name: string;                 // e.g. 'Reliance Industries Limited'
  exchange: string;             // 'NSE' | 'BSE' | 'NASDAQ' | 'BINANCE' | 'MCX'
  exchangeCode?: string;
  market: string;               // 'India Equity' | 'US Tech' | 'Crypto Spot' | 'India Benchmark'
  assetType: AssetCategory;
  currency: string;             // 'INR' | 'USD' | 'USDT'
  country: string;              // 'IN' | 'US' | 'GLOBAL'
  timezone: string;             // 'Asia/Kolkata' | 'America/New_York' | 'UTC'
  session: string;              // '09:15-15:30' | '09:30-16:00' | '24/7'
  status: 'active' | 'suspended' | 'closed';
  basePrice: number;
  providerId?: 'yahoo' | 'binance' | 'synthetic';
  providerSymbol?: string;
  aliases?: string[];
  underlying?: string;
  expiry?: string;
  strike?: number;
  optionType?: 'CE' | 'PE';
  couponRate?: string;
  maturityDate?: string;
}

export interface InstrumentSearchResponse {
  items: INormalizedInstrument[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface CategorySummary {
  id: string;
  label: string;
  count: number;
  supported: boolean;
}

export interface IWatchlistItem {
  symbol: string;
  name: string;
  exchange: string;
  assetType: string;
  price: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  updatedAt: number;
  isFavorite?: boolean;
}

export interface IWatchlist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  symbols: string[]; // List of symbols in order
}

export type WatchlistSortField = 'symbol' | 'price' | 'change' | 'changePercent' | 'volume';
export type SortDirection = 'asc' | 'desc' | 'none';

export interface IWatchlistColumnSettings {
  showChange: boolean;
  showPercent: boolean;
  showVolume: boolean;
  showExchange: boolean;
}

export const DEFAULT_COLUMN_SETTINGS: IWatchlistColumnSettings = {
  showChange: true,
  showPercent: true,
  showVolume: true,
  showExchange: true
};

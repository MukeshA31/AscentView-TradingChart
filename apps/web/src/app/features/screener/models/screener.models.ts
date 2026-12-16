export type FilterOperator = 
  | 'gt'          // >
  | 'gte'         // >=
  | 'lt'          // <
  | 'lte'         // <=
  | 'eq'          // ==
  | 'between'     // between min and max
  | 'above_sma20' // price above SMA 20
  | 'below_sma20' // price below SMA 20
  | 'above_sma50' // price above SMA 50
  | 'below_sma50' // price below SMA 50
  | 'rsi_oversold' // RSI < 30
  | 'rsi_overbought'; // RSI > 70

export type FilterFieldCategory = 'price' | 'volume' | 'technical' | 'fundamental' | 'market';

export interface IFilterDefinition {
  field: string;
  label: string;
  category: FilterFieldCategory;
  operators: FilterOperator[];
  unit?: string;
  type: 'number' | 'select' | 'boolean';
  options?: { label: string; value: any }[];
}

export interface IScreenerFilterRule {
  id: string;
  field: string;
  operator: FilterOperator;
  value: any;
  value2?: any; // For 'between'
}

export interface IScreenerPreset {
  id: string;
  name: string;
  description: string;
  rules: IScreenerFilterRule[];
}

export interface IScreenerMetricData {
  id: string;
  symbol: string;
  ticker: string;
  name: string;
  exchange: string;
  market: string;
  assetType: 'stock' | 'index' | 'crypto' | 'forex' | 'commodity';
  currency: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  avgVolume: number;
  relativeVolume: number; // Vol / AvgVol
  marketCap: number;      // in Cr / Millions
  peRatio: number;
  eps: number;
  dividendYield: number;
  rsi: number;
  sma20: number;
  sma50: number;
  priceVsSma20Percent: number;
  priceVsSma50Percent: number;
  sector: string;
}

export interface IScreenerQuery {
  rules: IScreenerFilterRule[];
  conjunction: 'AND' | 'OR';
  sortBy: string;
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface IScreenerResult {
  items: IScreenerMetricData[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

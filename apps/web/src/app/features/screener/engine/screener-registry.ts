import { IFilterDefinition, IScreenerPreset } from '../models/screener.models';

export const SCREENER_FILTER_DEFINITIONS: IFilterDefinition[] = [
  // Price
  {
    field: 'price',
    label: 'Last Price',
    category: 'price',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    unit: 'cur',
    type: 'number'
  },
  {
    field: 'changePercent',
    label: 'Price Change (%)',
    category: 'price',
    operators: ['gt', 'gte', 'lt', 'lte', 'between'],
    unit: '%',
    type: 'number'
  },

  // Volume
  {
    field: 'volume',
    label: 'Volume',
    category: 'volume',
    operators: ['gt', 'gte', 'lt', 'lte'],
    unit: 'shs',
    type: 'number'
  },
  {
    field: 'relativeVolume',
    label: 'Relative Volume (RVOL)',
    category: 'volume',
    operators: ['gt', 'gte', 'lt'],
    unit: 'x',
    type: 'number'
  },

  // Technical
  {
    field: 'rsi',
    label: 'RSI (14)',
    category: 'technical',
    operators: ['gt', 'lt', 'between', 'rsi_oversold', 'rsi_overbought'],
    unit: '',
    type: 'number'
  },
  {
    field: 'priceVsSma20Percent',
    label: 'Price vs SMA 20 (%)',
    category: 'technical',
    operators: ['gt', 'lt', 'above_sma20', 'below_sma20'],
    unit: '%',
    type: 'number'
  },
  {
    field: 'priceVsSma50Percent',
    label: 'Price vs SMA 50 (%)',
    category: 'technical',
    operators: ['gt', 'lt', 'above_sma50', 'below_sma50'],
    unit: '%',
    type: 'number'
  },

  // Fundamental
  {
    field: 'peRatio',
    label: 'P/E Ratio',
    category: 'fundamental',
    operators: ['gt', 'lt', 'between'],
    unit: 'x',
    type: 'number'
  },
  {
    field: 'marketCap',
    label: 'Market Cap',
    category: 'fundamental',
    operators: ['gt', 'gte', 'lt'],
    unit: 'M',
    type: 'number'
  },
  {
    field: 'dividendYield',
    label: 'Dividend Yield (%)',
    category: 'fundamental',
    operators: ['gt', 'gte'],
    unit: '%',
    type: 'number'
  },

  // Market
  {
    field: 'exchange',
    label: 'Exchange',
    category: 'market',
    operators: ['eq'],
    type: 'select',
    options: [
      { label: 'All Exchanges', value: 'ALL' },
      { label: 'NSE (India)', value: 'NSE' },
      { label: 'NASDAQ (US)', value: 'NASDAQ' },
      { label: 'BINANCE (Crypto)', value: 'BINANCE' }
    ]
  },
  {
    field: 'assetType',
    label: 'Asset Type',
    category: 'market',
    operators: ['eq'],
    type: 'select',
    options: [
      { label: 'All Assets', value: 'all' },
      { label: 'Stocks', value: 'stock' },
      { label: 'Indices', value: 'index' },
      { label: 'Crypto', value: 'crypto' }
    ]
  }
];

export const SCREENER_PRESETS: IScreenerPreset[] = [
  {
    id: 'preset-bullish-breakout',
    name: 'Bullish Breakout',
    description: 'Stocks trading above 20 SMA with RSI > 50 and positive momentum',
    rules: [
      { id: 'r1', field: 'changePercent', operator: 'gt', value: 1.0 },
      { id: 'r2', field: 'rsi', operator: 'gt', value: 55 },
      { id: 'r3', field: 'priceVsSma20Percent', operator: 'gt', value: 0 }
    ]
  },
  {
    id: 'preset-oversold-bounce',
    name: 'Oversold RSI Reversal',
    description: 'Assets with RSI < 35 indicating potential mean-reversion bounces',
    rules: [
      { id: 'r1', field: 'rsi', operator: 'lt', value: 35 }
    ]
  },
  {
    id: 'preset-high-volume',
    name: 'Unusual Volume Movers',
    description: 'Active symbols experiencing relative volume (RVOL) greater than 1.5x',
    rules: [
      { id: 'r1', field: 'relativeVolume', operator: 'gte', value: 1.5 },
      { id: 'r2', field: 'changePercent', operator: 'gt', value: 0.5 }
    ]
  },
  {
    id: 'preset-value-leaders',
    name: 'Value Growth (P/E < 30)',
    description: 'Equities with attractive valuation P/E < 30 and positive price action',
    rules: [
      { id: 'r1', field: 'peRatio', operator: 'lt', value: 30 },
      { id: 'r2', field: 'assetType', operator: 'eq', value: 'stock' }
    ]
  }
];

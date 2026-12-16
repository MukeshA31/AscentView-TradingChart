import { INSTRUMENT_CATALOG, INormalizedInstrument } from './instrument.catalog';

export type DataProviderId =
  | 'biquote'
  | 'swissquote'
  | 'binance'
  | 'yahoo'
  | 'twelvedata'
  | 'oanda'
  | 'synthetic';

export type PriceSemantics = 'mid' | 'last';

export interface InstrumentProviderMapping {
  symbol: string;
  displayName: string;
  assetClass: string;
  baseCurrency: string;
  quoteCurrency: string;
  quoteProvider: DataProviderId;
  quoteProviderName: string;
  quoteProviderSymbol: string;
  historicalProvider: DataProviderId | 'swissquote-recorder';
  historicalProviderName: string;
  historicalProviderSymbol: string;
  priceSemantics: PriceSemantics;
  pricePrecision: number;
  tickSize: number;
  sessionDescription: string;
  timezone: string;
  expectedUpdateMs: number;
  dataDelayMs: number;
}

const CANONICAL_SYMBOL_ALIASES: Record<string, string> = {
  XAUUSD: 'FX:XAUUSD',
  'XAU/USD': 'FX:XAUUSD',
  'OANDA:XAUUSD': 'FX:XAUUSD',
  'FOREXCOM:XAUUSD': 'FX:XAUUSD',
  'FX:XAUUSD': 'FX:XAUUSD',
  GOLD: 'MCX:GOLD',
};

export function canonicalizeInstrumentSymbol(symbol: string): string {
  const upper = (symbol || 'NSE:RELIANCE').trim().toUpperCase();
  return CANONICAL_SYMBOL_ALIASES[upper] || upper;
}

export function getAuthorizedHistoricalXauProvider(): {
  provider: 'twelvedata' | 'oanda' | 'swissquote-recorder';
  name: string;
  symbol: string;
} {
  if (process.env.TWELVEDATA_API_KEY) {
    return {
      provider: 'twelvedata',
      name: 'Twelve Data Spot FX API',
      symbol: 'XAU/USD',
    };
  }
  if (process.env.OANDA_API_KEY) {
    return {
      provider: 'oanda',
      name: 'OANDA v20 Practice/Live API',
      symbol: 'XAU_USD',
    };
  }
  return {
    provider: 'swissquote-recorder',
    name: 'Swissquote Live BBO Recorded 1m Bar Store',
    symbol: 'XAU/USD',
  };
}

export function getInstrumentMapping(rawSymbol: string): InstrumentProviderMapping {
  const symbol = canonicalizeInstrumentSymbol(rawSymbol);

  if (symbol === 'FX:XAUUSD') {
    return {
      symbol: 'FX:XAUUSD',
      displayName: 'Gold / US Dollar (Spot Gold)',
      assetClass: 'Precious Metal / Spot FX',
      baseCurrency: 'XAU',
      quoteCurrency: 'USD',
      quoteProvider: 'biquote',
      quoteProviderName: 'Biquote (ScoreCM.com)',
      quoteProviderSymbol: 'XAUUSD',
      historicalProvider: 'biquote',
      historicalProviderName: 'Biquote Spot XAUUSD OHLC',
      historicalProviderSymbol: 'XAUUSD',
      priceSemantics: 'mid',
      pricePrecision: 3,
      tickSize: 0.001,
      sessionDescription: '24/5 FX Spot (Sun 22:00 UTC – Fri 21:00 UTC; daily rollover break ~21:00–22:00 UTC)',
      timezone: 'UTC',
      expectedUpdateMs: 1000,
      dataDelayMs: 0,
    };
  }

  const inst: INormalizedInstrument | undefined = INSTRUMENT_CATALOG.find(
    i => i.symbol.toUpperCase() === symbol
  );

  if (inst) {
    const isCrypto = inst.providerId === 'binance';
    const isYahoo = inst.providerId === 'yahoo';
    const precision = inst.assetType === 'forex' ? 4 : 2;
    return {
      symbol: inst.symbol,
      displayName: inst.name,
      assetClass: inst.assetType,
      baseCurrency: inst.ticker,
      quoteCurrency: inst.currency,
      quoteProvider: inst.providerId,
      quoteProviderName: isCrypto
        ? 'Binance Public Spot API'
        : isYahoo
          ? 'Yahoo Finance Chart API'
          : 'AscentView Synthetic Reference',
      quoteProviderSymbol: inst.providerSymbol,
      historicalProvider: inst.providerId,
      historicalProviderName: isCrypto
        ? 'Binance Spot Klines'
        : isYahoo
          ? 'Yahoo Finance Historical Chart'
          : 'Synthetic Generator',
      historicalProviderSymbol: inst.providerSymbol,
      priceSemantics: 'last',
      pricePrecision: precision,
      tickSize: Number((1 / Math.pow(10, precision)).toFixed(precision)),
      sessionDescription: inst.session,
      timezone: inst.timezone,
      expectedUpdateMs: isCrypto ? 1000 : 5000,
      dataDelayMs: isYahoo ? 5000 : 0,
    };
  }

  return {
    symbol,
    displayName: symbol,
    assetClass: 'stock',
    baseCurrency: symbol.split(':')[1] || symbol,
    quoteCurrency: 'USD',
    quoteProvider: 'yahoo',
    quoteProviderName: 'Yahoo Finance Chart API',
    quoteProviderSymbol: symbol.split(':')[1] || symbol,
    historicalProvider: 'yahoo',
    historicalProviderName: 'Yahoo Finance Historical Chart',
    historicalProviderSymbol: symbol.split(':')[1] || symbol,
    priceSemantics: 'last',
    pricePrecision: 2,
    tickSize: 0.01,
    sessionDescription: 'Exchange Hours',
    timezone: 'UTC',
    expectedUpdateMs: 5000,
    dataDelayMs: 5000,
  };
}

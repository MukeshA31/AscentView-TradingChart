import { INSTRUMENT_CATALOG } from './instrument.catalog';
import { canonicalizeInstrumentSymbol, getInstrumentMapping } from './instrument-mapping.service';

export type FlowQuality = 'EXCHANGE_TRADE_DATA' | 'VENUE_TRADE_DATA' | 'INFERRED_TRADE_SIDE'
  | 'CANDLE_VOLUME_ESTIMATE' | 'QUOTE_TICK_PROXY' | 'CROSS_MARKET_REFERENCE' | 'UNAVAILABLE';

const spotTicks = new Map([
  ['BINANCE:BTCUSDT', '0.01'], ['BINANCE:ETHUSDT', '0.01'],
  ['BINANCE:SOLUSDT', '0.01'], ['BINANCE:BNBUSDT', '0.1']
]);

function capabilities(symbol: string, venue: string, provider: string, delayMs: number) {
  const tick = provider === 'binance' ? spotTicks.get(symbol) : undefined;
  const supported = !!tick;
  const candles = ['binance', 'yahoo','biquote'].includes(provider);
  return {
    provider, venue, tick, delayMs, historicalCandles: candles,
    realtimeQuotes: ['binance','biquote','swissquote'].includes(provider),
    tradeStream: supported, historicalTrades: supported, aggressorSide: supported,
    exchangeVolume: provider === 'binance', tickVolume: provider==='biquote',
    orderBook: supported, historicalOrderBook: false, footprint: supported,
    genuineDelta: supported, estimatedDelta: candles && provider!=='biquote', volumeProfile: supported,
    quality: (supported ? 'EXCHANGE_TRADE_DATA' : 'UNAVAILABLE') as FlowQuality,
    coverage: supported ? 'Bounded Binance Spot aggregate trades' : 'No verified execution feed',
    distribution: 'Permission required before redistribution'
  };
}

export interface InstrumentSpecification {
  orderFlow: ReturnType<typeof capabilities>;
  instrumentId: string;
  symbol: string;
  assetClass: string;
  exchange: string;
  dataProvider: string;
  providerSymbol: string;
  tickSize: number;
  lotSize: number;
  contractMultiplier: number;
  baseCurrency: string;
  quoteCurrency: string;
  tradingSession: string;
  timezone: string;
  pricePrecision: number;
  executionProvider: string;
  dataSourceMetadata: {
    isSimulated: boolean;
    delayMs: number;
    researchOnly: boolean;
  };
}

function resolveContractSpecs(symbol: string, assetType: string): { lotSize: number; contractMultiplier: number } {
  const upper = symbol.toUpperCase();
  if (upper === 'FX:XAUUSD') return { lotSize: 0.01, contractMultiplier: 100 };
  if (upper === 'FX:XAGUSD') return { lotSize: 0.01, contractMultiplier: 5000 };
  if (assetType === 'forex') return { lotSize: 0.01, contractMultiplier: 100000 };
  if (assetType === 'futures') return { lotSize: 1, contractMultiplier: 100 };
  if (assetType === 'crypto') return { lotSize: 0.0001, contractMultiplier: 1 };
  return { lotSize: 1, contractMultiplier: 1 };
}

export function getInstrumentSpecification(rawSymbol: string): InstrumentSpecification | null {
  const canonical = canonicalizeInstrumentSymbol(rawSymbol);
  const inst = INSTRUMENT_CATALOG.find(i => i.symbol.toUpperCase() === canonical);
  if (!inst) return null;

  const mapping = getInstrumentMapping(canonical);
  const { lotSize, contractMultiplier } = resolveContractSpecs(canonical, inst.assetType);

  return {
    instrumentId: inst.id,
    orderFlow: capabilities(inst.symbol, inst.exchange, mapping.quoteProvider, mapping.dataDelayMs),
    symbol: inst.symbol,
    assetClass: inst.assetType,
    exchange: inst.exchange,
    dataProvider: mapping.quoteProvider,
    providerSymbol: mapping.quoteProviderSymbol,
    tickSize: mapping.tickSize,
    lotSize,
    contractMultiplier,
    baseCurrency: mapping.baseCurrency,
    quoteCurrency: mapping.quoteCurrency,
    tradingSession: mapping.sessionDescription,
    timezone: mapping.timezone,
    pricePrecision: mapping.pricePrecision,
    executionProvider: 'paper-sim',
    dataSourceMetadata: {
      isSimulated: mapping.quoteProvider === 'synthetic',
      delayMs: mapping.dataDelayMs,
      researchOnly: true,
    },
  };
}

export function listInstrumentRegistry(): InstrumentSpecification[] {
  return INSTRUMENT_CATALOG.map(i => getInstrumentSpecification(i.symbol)!).filter(Boolean);
}

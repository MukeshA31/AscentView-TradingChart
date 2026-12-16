import { INSTRUMENT_CATALOG } from './instrument.catalog';
import { canonicalizeInstrumentSymbol, getInstrumentMapping } from './instrument-mapping.service';

export interface InstrumentSpecification {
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

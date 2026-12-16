import { INSTRUMENT_CATALOG } from '../market/instrument.catalog';
import {
  DataCapabilityKey,
  DataReadinessReport,
  ProviderCapabilityMatrix,
  StrategyFamilyContract
} from './strategy-v2.types';

export const PROVIDER_CAPABILITY_MATRIX: Record<string, ProviderCapabilityMatrix> = {
  yahoo: {
    providerId: 'yahoo',
    displayName: 'Yahoo Finance Chart API',
    capabilities: {
      historicalOhlcv: true,
      historicalIntraday: true,
      historicalTick: false,
      historicalBidAsk: false,
      historicalOrderBook: false,
      historicalTradeAggressor: false,
      historicalOptionChains: false,
      historicalGreeks: false,
      historicalImpliedVolatility: false,
      corporateActions: false,
      tradingCalendars: true,
      fundingRates: false,
      borrowingCosts: false
    },
    notes: [
      'Provides split-adjusted OHLCV daily and intraday bars for equities, indices, and futures.',
      'Does NOT provide historical Level-2 order book, tick quotes, or historical option-chain quotes.'
    ]
  },
  binance: {
    providerId: 'binance',
    displayName: 'Binance Public Spot API',
    capabilities: {
      historicalOhlcv: true,
      historicalIntraday: true,
      historicalTick: false,
      historicalBidAsk: false,
      historicalOrderBook: false,
      historicalTradeAggressor: true,
      historicalOptionChains: false,
      historicalGreeks: false,
      historicalImpliedVolatility: false,
      corporateActions: false,
      tradingCalendars: true,
      fundingRates: false,
      borrowingCosts: false
    },
    notes: [
      'Provides continuous 24/7 crypto klines with taker-buy base volume (aggressor proxy).',
      'Historical depth snapshots and options chains are unavailable.'
    ]
  },
  swissquote: {
    providerId: 'swissquote',
    displayName: 'Swissquote Public BBO Feed (XAUUSD)',
    capabilities: {
      historicalOhlcv: true,
      historicalIntraday: true,
      historicalTick: false,
      historicalBidAsk: true,
      historicalOrderBook: false,
      historicalTradeAggressor: false,
      historicalOptionChains: false,
      historicalGreeks: false,
      historicalImpliedVolatility: false,
      corporateActions: false,
      tradingCalendars: true,
      fundingRates: false,
      borrowingCosts: false
    },
    notes: [
      'Provides live BBO spread for XAUUSD; decentralized FX spot lacks centralized traded volume.'
    ]
  },
  biquote: {
    providerId: 'biquote',
    displayName: 'Biquote FX Provider',
    capabilities: {
      historicalOhlcv: true,
      historicalIntraday: true,
      historicalTick: false,
      historicalBidAsk: false,
      historicalOrderBook: false,
      historicalTradeAggressor: false,
      historicalOptionChains: false,
      historicalGreeks: false,
      historicalImpliedVolatility: false,
      corporateActions: false,
      tradingCalendars: true,
      fundingRates: false,
      borrowingCosts: false
    },
    notes: [
      'FX candles carry tick-count proxy rather than centralized exchange volume.'
    ]
  },
  synthetic: {
    providerId: 'synthetic',
    displayName: 'Deterministic Synthetic Research Fixture',
    capabilities: {
      historicalOhlcv: true,
      historicalIntraday: true,
      historicalTick: true,
      historicalBidAsk: true,
      historicalOrderBook: false,
      historicalTradeAggressor: true,
      historicalOptionChains: true,
      historicalGreeks: true,
      historicalImpliedVolatility: true,
      corporateActions: false,
      tradingCalendars: true,
      fundingRates: true,
      borrowingCosts: true
    },
    notes: [
      'Synthetic engineering fixture ONLY — used for deterministic unit & E2E verification, never real profitability evidence.'
    ]
  }
};

export function resolveProviderForInstrument(symbol: string, useSyntheticFixture = false): {
  providerId: string;
  assetType: string;
  found: boolean;
} {
  if (useSyntheticFixture) {
    return { providerId: 'synthetic', assetType: 'synthetic', found: true };
  }
  const upper = symbol.toUpperCase();
  const entry = INSTRUMENT_CATALOG.find(
    i => i.symbol.toUpperCase() === upper || i.ticker.toUpperCase() === upper || (i.aliases ?? []).some(a => a.toUpperCase() === upper)
  );
  if (!entry) {
    // Infer sensible provider for FX / Crypto symbols
    if (upper.includes('USDT') || upper.includes('BTC') || upper.includes('ETH')) {
      return { providerId: 'binance', assetType: 'crypto', found: true };
    }
    if (upper === 'XAUUSD' || upper === 'FX:XAUUSD') {
      return { providerId: 'swissquote', assetType: 'forex', found: true };
    }
    if (upper.startsWith('FX:') || upper.length === 6) {
      return { providerId: 'yahoo', assetType: 'forex', found: true };
    }
    return { providerId: 'yahoo', assetType: 'stock', found: false };
  }
  return {
    providerId: entry.providerId,
    assetType: entry.assetType,
    found: true
  };
}

export function evaluateStrategyDataReadiness(
  contract: {
    id: string;
    requiredCapabilities: DataCapabilityKey[];
    optionalCapabilities: DataCapabilityKey[];
    supportedAssetClasses: Array<'indian' | 'crypto' | 'forex' | 'options'>;
  },
  instrument: string,
  options: { useSyntheticFixture?: boolean; candleCount?: number; minCandles?: number } = {}
): DataReadinessReport {
  const resolved = resolveProviderForInstrument(instrument, Boolean(options.useSyntheticFixture));
  const matrix = PROVIDER_CAPABILITY_MATRIX[resolved.providerId] ?? PROVIDER_CAPABILITY_MATRIX.yahoo;

  const missingRequired: DataCapabilityKey[] = [];
  for (const cap of contract.requiredCapabilities) {
    if (!matrix.capabilities[cap]) {
      missingRequired.push(cap);
    }
  }

  const missingOptional: DataCapabilityKey[] = [];
  for (const cap of contract.optionalCapabilities) {
    if (!matrix.capabilities[cap]) {
      missingOptional.push(cap);
    }
  }

  const disclosures: string[] = [...matrix.notes];
  let status: DataReadinessReport['status'] = 'READY';

  if (missingRequired.length > 0) {
    status = 'DATA_REQUIRED';
    disclosures.push(
      `Missing required historical data capabilities from ${matrix.displayName}: ${missingRequired.join(', ')}. Switch to labeled synthetic fixture mode for deterministic engineering validation.`
    );
  } else if (options.candleCount !== undefined && options.minCandles !== undefined && options.candleCount < options.minCandles) {
    status = 'INSUFFICIENT_HISTORY';
    disclosures.push(`Only ${options.candleCount} bars available; strategy requires at least ${options.minCandles} bars.`);
  } else if (missingOptional.length > 0 || (resolved.assetType === 'forex' && contract.requiredCapabilities.includes('historicalOhlcv'))) {
    status = 'LIMITED_DATA';
    if (resolved.assetType === 'forex') {
      disclosures.push('Forex instruments do not have centralized traded volume; volume-dependent conditions use tick-activity proxies or are skipped.');
    }
    if (missingOptional.length > 0) {
      disclosures.push(`Optional capabilities unavailable (${missingOptional.join(', ')}); candle-level execution proxies disclosed.`);
    }
  }

  return {
    status,
    strategyId: contract.id,
    instrument,
    providerId: resolved.providerId,
    requiredCapabilities: contract.requiredCapabilities,
    optionalCapabilities: contract.optionalCapabilities,
    missingRequired,
    missingOptional,
    disclosures
  };
}

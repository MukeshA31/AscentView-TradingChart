import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { computeIndicatorSnapshot } from '../analysis/quant-indicators.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { RegimeLabel } from './strategy-compiler.service';

export interface RegimeClassificationResult {
  symbol: string;
  timeframe: string;
  regime: RegimeLabel;
  abstained: boolean;
  reason?: string;
  probabilities: Record<RegimeLabel, number>;
  supportingFeatures: {
    adx14: number | null;
    atrPct: number | null;
    bbWidthPct: number | null;
    ema20SlopePct: number | null;
    avgVolume: number | null;
    structureTrend: string;
  };
  dataQuality: 'LIVE' | 'CACHED' | 'SYNTHETIC' | 'CUSTOM' | 'INSUFFICIENT';
  modelVersion: string;
  predictedAt: number;
}

function zeroProbs(): Record<RegimeLabel, number> {
  return {
    BULLISH_TREND: 0,
    BEARISH_TREND: 0,
    SIDEWAYS_RANGE: 0,
    VOLATILITY_COMPRESSION: 0,
    VOLATILITY_EXPANSION: 0,
    HIGH_VOLATILITY: 0,
    LOW_LIQUIDITY: 0,
    UNCERTAIN: 0,
  };
}

export async function classifyMarketRegime8(
  symbol: string,
  timeframe = '15m',
  options?: { asOf?: number; customCandles?: ICandle[] }
): Promise<RegimeClassificationResult> {
  const asOf = options?.asOf ?? Date.now();
  let candles: ICandle[];
  let dataQuality: RegimeClassificationResult['dataQuality'] = 'CUSTOM';

  if (options?.customCandles) {
    candles = options.customCandles.filter(c => c.timestamp <= asOf);
  } else {
    const feed = await getCandlesWithLiveFallback(symbol, timeframe, 180);
    dataQuality = feed.dataSource;
    candles = feed.candles.filter(c => c.timestamp <= asOf);
  }

  if (dataQuality === 'SYNTHETIC' || candles.length < 30) {
    const probs = zeroProbs();
    probs.UNCERTAIN = 1;
    return {
      symbol,
      timeframe,
      regime: 'UNCERTAIN',
      abstained: true,
      reason:
        dataQuality === 'SYNTHETIC'
          ? 'Abstaining: synthetic fallback candles are not valid for regime classification.'
          : `Abstaining: insufficient candles (${candles.length} < 30).`,
      probabilities: probs,
      supportingFeatures: {
        adx14: null,
        atrPct: null,
        bbWidthPct: null,
        ema20SlopePct: null,
        avgVolume: null,
        structureTrend: 'UNKNOWN',
      },
      dataQuality: dataQuality === 'SYNTHETIC' ? 'SYNTHETIC' : 'INSUFFICIENT',
      modelVersion: 'regime-stat-v2.0.0',
      predictedAt: asOf,
    };
  }

  const snap = computeIndicatorSnapshot(symbol, timeframe, candles, asOf);
  const structure = detectMarketStructure(symbol, timeframe, candles, 3, 3, asOf);
  const lastPrice = candles[candles.length - 1].close;
  const atr = snap.atr14 ?? 0;
  const atrPct = lastPrice > 0 ? Number(((atr / lastPrice) * 100).toFixed(3)) : null;
  const bbWidthPct =
    snap.bollinger20 && snap.bollinger20.middle > 0
      ? Number((((snap.bollinger20.upper - snap.bollinger20.lower) / snap.bollinger20.middle) * 100).toFixed(3))
      : null;

  const ema20 = snap.ema['20'];
  const ema50 = snap.ema['50'];
  const ema20SlopePct =
    ema20 && ema50 && ema50 > 0 ? Number((((ema20 - ema50) / ema50) * 100).toFixed(3)) : null;

  const vols = candles.slice(-20).map(c => c.volume || 0);
  const avgVolume = vols.length > 0 ? Number((vols.reduce((a, b) => a + b, 0) / vols.length).toFixed(2)) : null;

  const scores = zeroProbs();
  const adx = snap.adx14 ?? 18;

  if (avgVolume !== null && avgVolume === 0 && !symbol.startsWith('FX:')) {
    scores.LOW_LIQUIDITY += 0.65;
  }
  if (bbWidthPct !== null && bbWidthPct < 1.0) {
    scores.VOLATILITY_COMPRESSION += 0.55;
  } else if (bbWidthPct !== null && bbWidthPct > 4.0) {
    scores.HIGH_VOLATILITY += 0.5;
    scores.VOLATILITY_EXPANSION += 0.3;
  }

  if (adx >= 22 && structure.trend === 'BULLISH' && (ema20SlopePct ?? 0) > 0) {
    scores.BULLISH_TREND += 0.65;
  } else if (adx >= 22 && structure.trend === 'BEARISH' && (ema20SlopePct ?? 0) < 0) {
    scores.BEARISH_TREND += 0.65;
  } else {
    scores.SIDEWAYS_RANGE += 0.45;
  }

  if (atrPct !== null && atrPct > 1.8) {
    scores.HIGH_VOLATILITY += 0.25;
  }

  const sum = Object.values(scores).reduce((a, b) => a + b, 0);
  const probs = zeroProbs();
  let topRegime: RegimeLabel = 'UNCERTAIN';
  let topProb = 0;

  if (sum <= 0.1) {
    probs.UNCERTAIN = 1;
    return {
      symbol,
      timeframe,
      regime: 'UNCERTAIN',
      abstained: true,
      reason: 'Features are inconclusive; abstaining from regime classification.',
      probabilities: probs,
      supportingFeatures: {
        adx14: snap.adx14,
        atrPct,
        bbWidthPct,
        ema20SlopePct,
        avgVolume,
        structureTrend: structure.trend,
      },
      dataQuality,
      modelVersion: 'regime-stat-v2.0.0',
      predictedAt: asOf,
    };
  }

  for (const k of Object.keys(scores) as RegimeLabel[]) {
    probs[k] = Number((scores[k] / sum).toFixed(4));
    if (probs[k] > topProb) {
      topProb = probs[k];
      topRegime = k;
    }
  }

  return {
    symbol,
    timeframe,
    regime: topRegime,
    abstained: false,
    probabilities: probs,
    supportingFeatures: {
      adx14: snap.adx14,
      atrPct,
      bbWidthPct,
      ema20SlopePct,
      avgVolume,
      structureTrend: structure.trend,
    },
    dataQuality,
    modelVersion: 'regime-stat-v2.0.0',
    predictedAt: asOf,
  };
}

import { IndicatorSnapshot } from '../analysis/quant-indicators.service';
import { MarketStructureResult } from '../analysis/market-structure.service';
import { LiquidityAnalysisResult } from '../analysis/liquidity.service';
import { SmcZonesResult } from '../analysis/smc-zones.service';
import { StrategySignal } from '../strategies/strategy.types';
import { ConfluenceFactor, ConfluenceScoreResult } from './ai.types';

export interface TimeframeAnalysisSlice {
  timeframe: string;
  indicators: IndicatorSnapshot;
  structure: MarketStructureResult;
  liquidity: LiquidityAnalysisResult;
  zones: SmcZonesResult;
}

export function computeConfluenceScore(
  instrument: string,
  primaryTimeframe: string,
  slices: TimeframeAnalysisSlice[],
  signals: StrategySignal[]
): ConfluenceScoreResult {
  const factors: ConfluenceFactor[] = [];
  if (slices.length === 0) {
    return {
      instrument,
      primaryTimeframe,
      timeframesAnalyzed: [],
      totalScore: 0,
      factors: [],
      directionalBias: 'NEUTRAL',
      evaluatedAt: Date.now(),
      disclaimer: 'Confluence score (0-100) measures multi-factor technical alignment, NOT a probability of trade success.'
    };
  }

  // 1. Trend Alignment (0-20)
  const bullCount = slices.filter(s => s.structure.trend === 'BULLISH').length;
  const bearCount = slices.filter(s => s.structure.trend === 'BEARISH').length;
  const dominantCount = Math.max(bullCount, bearCount);
  const trendScore = Math.round((dominantCount / slices.length) * 20);
  const directionalBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    bullCount > bearCount ? 'BULLISH' : bearCount > bullCount ? 'BEARISH' : 'NEUTRAL';

  factors.push({
    name: 'Trend Alignment',
    score: trendScore,
    maxScore: 20,
    detail: `${dominantCount}/${slices.length} timeframes aligned (${directionalBias})`
  });

  // 2. Structure Events (0-15)
  const primary = slices.find(s => s.timeframe === primaryTimeframe) ?? slices[0];
  const hasRecentBos = primary.structure.events.some(e => e.eventType === 'BOS' || e.eventType === 'CHOCH');
  const structureScore = hasRecentBos ? 15 : 5;
  factors.push({
    name: 'Structure Alignment',
    score: structureScore,
    maxScore: 15,
    detail: hasRecentBos ? 'Confirmed BOS/CHoCH present on primary timeframe' : 'No recent BOS/CHoCH event'
  });

  // 3. Liquidity Events (0-15)
  const hasSweep = primary.liquidity.sweeps.some(s => s.swept);
  const liqScore = hasSweep ? 15 : primary.liquidity.levels.length > 0 ? 8 : 0;
  factors.push({
    name: 'Liquidity Events',
    score: liqScore,
    maxScore: 15,
    detail: hasSweep ? 'Confirmed liquidity sweep detected' : `${primary.liquidity.levels.length} liquidity levels mapped`
  });

  // 4. OB / FVG Confluence (0-15)
  const activeObs = primary.zones.orderBlocks.filter(z => !z.invalidated).length;
  const activeFvgs = primary.zones.fvgs.filter(z => !z.invalidated).length;
  const smcScore = activeObs > 0 && activeFvgs > 0 ? 15 : activeObs > 0 || activeFvgs > 0 ? 8 : 0;
  factors.push({
    name: 'OB/FVG Confluence',
    score: smcScore,
    maxScore: 15,
    detail: `${activeObs} active Order Blocks, ${activeFvgs} active FVGs`
  });

  // 5. Indicator Agreement (0-15)
  const rsi = primary.indicators.rsi14;
  const adx = primary.indicators.adx14;
  let indScore = 5;
  if (adx != null && adx >= 20) indScore += 5;
  if (rsi != null && ((directionalBias === 'BULLISH' && rsi > 50) || (directionalBias === 'BEARISH' && rsi < 50))) {
    indScore += 5;
  }
  factors.push({
    name: 'Indicator Agreement',
    score: indScore,
    maxScore: 15,
    detail: `ADX=${adx?.toFixed(1) ?? 'N/A'}, RSI=${rsi?.toFixed(1) ?? 'N/A'}`
  });

  // 6. Volatility Suitability (0-10)
  const volScore = primary.indicators.atr14 != null ? 10 : 0;
  factors.push({
    name: 'Volatility Suitability',
    score: volScore,
    maxScore: 10,
    detail: primary.indicators.atr14 != null ? `ATR(14)=${primary.indicators.atr14.toFixed(4)}` : 'ATR unavailable'
  });

  // 7. Strategy Confirmation (0-10)
  const confirmedSignals = signals.filter(s => s.confirmationStatus === 'CONFIRMED');
  const stratScore = confirmedSignals.length > 0 ? 10 : 0;
  factors.push({
    name: 'Strategy Confirmation',
    score: stratScore,
    maxScore: 10,
    detail: `${confirmedSignals.length} confirmed strategy signal(s)`
  });

  const totalScore = factors.reduce((sum, f) => sum + f.score, 0);

  return {
    instrument,
    primaryTimeframe,
    timeframesAnalyzed: slices.map(s => s.timeframe),
    totalScore,
    factors,
    directionalBias,
    evaluatedAt: Date.now(),
    disclaimer: 'Confluence score (0-100) measures multi-factor technical alignment, NOT a probability of trade success.'
  };
}

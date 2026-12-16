import { IndicatorSnapshot } from '../analysis/quant-indicators.service';
import { MarketStructureResult } from '../analysis/market-structure.service';
import { MarketRegimeLabel, MarketRegimeResult } from './ai.types';

export function detectMarketRegime(
  instrument: string,
  timeframe: string,
  indicators: IndicatorSnapshot,
  structure: MarketStructureResult,
  currentPrice: number
): MarketRegimeResult {
  const supportingEvidence: string[] = [];
  const conflictingEvidence: string[] = [];

  const adx = indicators.adx14;
  const atr = indicators.atr14;
  const ema20 = indicators.ema['20'];
  const ema50 = indicators.ema['50'];
  const bb = indicators.bollinger20;

  let regime: MarketRegimeLabel = 'Uncertain or mixed conditions';
  let confidence = 45;

  const atrPct = atr != null && currentPrice > 0 ? (atr / currentPrice) * 100 : null;
  const bbWidthPct = bb && bb.middle > 0 ? ((bb.upper - bb.lower) / bb.middle) * 100 : null;

  if (adx != null && adx >= 25) {
    if (structure.trend === 'BULLISH' && ema20 != null && ema50 != null && ema20 > ema50) {
      regime = 'Bullish trend';
      confidence = Math.min(90, 55 + Math.round(adx - 20));
      supportingEvidence.push(`ADX(14)=${adx.toFixed(1)} indicates strong trend`, `Structure trend is BULLISH`, `EMA20 > EMA50`);
    } else if (structure.trend === 'BEARISH' && ema20 != null && ema50 != null && ema20 < ema50) {
      regime = 'Bearish trend';
      confidence = Math.min(90, 55 + Math.round(adx - 20));
      supportingEvidence.push(`ADX(14)=${adx.toFixed(1)} indicates strong trend`, `Structure trend is BEARISH`, `EMA20 < EMA50`);
    } else {
      regime = 'Uncertain or mixed conditions';
      confidence = 40;
      conflictingEvidence.push(`ADX(14)=${adx.toFixed(1)} is elevated, but EMA alignment and structure (${structure.trend}) conflict`);
    }
  } else if (adx != null && adx < 18) {
    regime = 'Sideways/range-bound';
    confidence = 65;
    supportingEvidence.push(`ADX(14)=${adx.toFixed(1)} < 18 indicates weak directional trend`);
  }

  if (bbWidthPct != null && bbWidthPct > 3.5) {
    if (regime === 'Uncertain or mixed conditions') {
      regime = 'High volatility';
      confidence = 68;
    }
    supportingEvidence.push(`Bollinger Band width ${bbWidthPct.toFixed(2)}% indicates expanded volatility`);
  } else if (bbWidthPct != null && bbWidthPct < 1.0) {
    if (regime === 'Sideways/range-bound' || regime === 'Uncertain or mixed conditions') {
      regime = 'Volatility contraction';
      confidence = 65;
    }
    supportingEvidence.push(`Bollinger Band width ${bbWidthPct.toFixed(2)}% indicates volatility contraction`);
  }

  if (atrPct != null) {
    supportingEvidence.push(`ATR(14) is ${atrPct.toFixed(2)}% of price`);
  }

  return {
    instrument,
    timeframe,
    regime,
    confidenceScore: confidence,
    supportingEvidence,
    conflictingEvidence,
    timestamp: indicators.lastClosedTimestamp ?? Date.now(),
    modelVersion: 'regime-rules-v1.0.0',
    disclaimer: 'Confidence score reflects rule alignment on historical closed bars, not a guaranteed probability of future price movement.'
  };
}

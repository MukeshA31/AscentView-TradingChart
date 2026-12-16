import { ICandle } from '../market/market.service';
import { filterConfirmedClosedCandles } from '../market/multi-timeframe.service';
import { SwingPoint } from './market-structure.service';

export interface LiquidityLevel {
  type: 'BSL' | 'SSL' | 'EQH' | 'EQL' | 'PDH' | 'PDL' | 'SESSION_HIGH' | 'SESSION_LOW';
  price: number;
  timestamp: number;
  swept: boolean;
  sweepTimestamp?: number;
  scope: 'INTERNAL' | 'EXTERNAL';
}

export interface LiquidityAnalysisResult {
  instrument: string;
  timeframe: string;
  tolerancePrice: number;
  levels: LiquidityLevel[];
  sweeps: LiquidityLevel[];
  evaluatedAt: number;
}

export function analyzeLiquidity(
  instrument: string,
  timeframe: string,
  rawCandles: ICandle[],
  swings: SwingPoint[],
  tolerancePct: number = 0.0008,
  nowMs: number = Date.now()
): LiquidityAnalysisResult {
  const { closed } = filterConfirmedClosedCandles(rawCandles, timeframe, nowMs);
  const last = closed[closed.length - 1];
  const refPrice = last?.close || 100;
  const tolerancePrice = Math.round(refPrice * tolerancePct * 10000) / 10000;
  const levels: LiquidityLevel[] = [];

  const highs = swings.filter(s => s.type === 'HIGH');
  const lows = swings.filter(s => s.type === 'LOW');

  for (const h of highs.slice(-6)) {
    levels.push({ type: 'BSL', price: h.price, timestamp: h.timestamp, swept: false, scope: 'EXTERNAL' });
  }
  for (const l of lows.slice(-6)) {
    levels.push({ type: 'SSL', price: l.price, timestamp: l.timestamp, swept: false, scope: 'EXTERNAL' });
  }

  // Equal Highs / Equal Lows within tolerance
  for (let i = 1; i < highs.length; i++) {
    if (Math.abs(highs[i].price - highs[i - 1].price) <= tolerancePrice) {
      levels.push({ type: 'EQH', price: highs[i].price, timestamp: highs[i].timestamp, swept: false, scope: 'INTERNAL' });
    }
  }
  for (let i = 1; i < lows.length; i++) {
    if (Math.abs(lows[i].price - lows[i - 1].price) <= tolerancePrice) {
      levels.push({ type: 'EQL', price: lows[i].price, timestamp: lows[i].timestamp, swept: false, scope: 'INTERNAL' });
    }
  }

  // Confirmed sweep rule: wick pierces level AND candle closes back inside
  const sweeps: LiquidityLevel[] = [];
  if (closed.length >= 2) {
    const checkBars = closed.slice(-10);
    for (const lvl of levels) {
      for (const bar of checkBars) {
        if (bar.timestamp <= lvl.timestamp) continue;
        if ((lvl.type === 'BSL' || lvl.type === 'EQH') && bar.high > lvl.price && bar.close < lvl.price) {
          lvl.swept = true;
          lvl.sweepTimestamp = bar.timestamp;
          sweeps.push({ ...lvl });
          break;
        }
        if ((lvl.type === 'SSL' || lvl.type === 'EQL') && bar.low < lvl.price && bar.close > lvl.price) {
          lvl.swept = true;
          lvl.sweepTimestamp = bar.timestamp;
          sweeps.push({ ...lvl });
          break;
        }
      }
    }
  }

  return { instrument, timeframe, tolerancePrice, levels, sweeps, evaluatedAt: nowMs };
}

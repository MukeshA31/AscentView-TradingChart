import { getCandlesWithLiveFallback, ICandle, resolveIntervalMinutes } from './market.service';
import { canonicalizeInstrumentSymbol } from './instrument-mapping.service';

export type TimeframeBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface TimeframeAnalysisResult {
  timeframe: string;
  role: string;
  closedCandleCount: number;
  incompleteBarExcluded: boolean;
  lastClosedTimestamp: number | null;
  lastClosedClose: number | null;
  ema20: number | null;
  ema50: number | null;
  trend: TimeframeBias;
  dataGapCount: number;
}

export interface MultiTimeframeAnalysis {
  symbol: string;
  evaluatedAt: number;
  intradayBias: TimeframeBias;
  alignmentScore: number;
  timeframes: TimeframeAnalysisResult[];
}

export const DEFAULT_MTF_HIERARCHY: { timeframe: string; role: string }[] = [
  { timeframe: 'D', role: 'Major directional bias' },
  { timeframe: '4h', role: 'Major market structure' },
  { timeframe: '1h', role: 'Intraday direction' },
  { timeframe: '15m', role: 'Setup identification' },
  { timeframe: '5m', role: 'Entry confirmation' },
  { timeframe: '1m', role: 'Execution refinement' },
];

export function computeEma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const k = 2 / (period + 1);
  let ema = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return Math.round(ema * 1000) / 1000;
}

export function filterConfirmedClosedCandles(
  candles: ICandle[],
  timeframe: string,
  nowMs: number = Date.now()
): { closed: ICandle[]; incompleteExcluded: boolean } {
  const intervalMs = resolveIntervalMinutes(timeframe) * 60_000;
  const closed = candles.filter(c => c.timestamp + intervalMs <= nowMs);
  return {
    closed,
    incompleteExcluded: closed.length < candles.length,
  };
}

export function detectDataGaps(candles: ICandle[], timeframe: string): number {
  if (candles.length < 2) return 0;
  const intervalMs = resolveIntervalMinutes(timeframe) * 60_000;
  let gaps = 0;
  for (let i = 1; i < candles.length; i++) {
    const diff = candles[i].timestamp - candles[i - 1].timestamp;
    // Allow normal weekend/session breaks for daily/intraday; flag > 2x expected interval on 1m..1h
    if (intervalMs <= 60 * 60_000 && diff > intervalMs * 2 && diff < 12 * 60 * 60_000) {
      gaps += 1;
    }
  }
  return gaps;
}

export function analyzeClosedTimeframe(
  candles: ICandle[],
  timeframe: string,
  role: string,
  nowMs: number = Date.now()
): TimeframeAnalysisResult {
  const { closed, incompleteExcluded } = filterConfirmedClosedCandles(candles, timeframe, nowMs);
  const closes = closed.map(c => c.close);
  const ema20 = computeEma(closes, 20);
  const ema50 = computeEma(closes, 50);
  const last = closed[closed.length - 1] || null;

  let trend: TimeframeBias = 'NEUTRAL';
  if (ema20 !== null && ema50 !== null && last) {
    if (ema20 > ema50 && last.close >= ema20) trend = 'BULLISH';
    else if (ema20 < ema50 && last.close <= ema20) trend = 'BEARISH';
  }

  return {
    timeframe,
    role,
    closedCandleCount: closed.length,
    incompleteBarExcluded: incompleteExcluded,
    lastClosedTimestamp: last?.timestamp ?? null,
    lastClosedClose: last?.close ?? null,
    ema20,
    ema50,
    trend,
    dataGapCount: detectDataGaps(closed, timeframe),
  };
}

export async function runMultiTimeframeAnalysis(
  rawSymbol: string,
  nowMs: number = Date.now()
): Promise<MultiTimeframeAnalysis> {
  const symbol = canonicalizeInstrumentSymbol(rawSymbol);
  const results = await Promise.all(
    DEFAULT_MTF_HIERARCHY.map(async item => {
      const res = await getCandlesWithLiveFallback(symbol, item.timeframe, 120);
      return analyzeClosedTimeframe(res.candles, item.timeframe, item.role, nowMs);
    })
  );

  const bullCount = results.filter(r => r.trend === 'BULLISH').length;
  const bearCount = results.filter(r => r.trend === 'BEARISH').length;
  const intradayBias: TimeframeBias =
    bullCount > bearCount ? 'BULLISH' : bearCount > bullCount ? 'BEARISH' : 'NEUTRAL';
  const alignmentScore = Math.round((Math.max(bullCount, bearCount) / results.length) * 100);

  return {
    symbol,
    evaluatedAt: nowMs,
    intradayBias,
    alignmentScore,
    timeframes: results,
  };
}

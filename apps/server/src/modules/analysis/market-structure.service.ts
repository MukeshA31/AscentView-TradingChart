import { ICandle } from '../market/market.service';
import { filterConfirmedClosedCandles } from '../market/multi-timeframe.service';
import { calcAtrSeries } from './quant-indicators.service';

export interface SwingPoint {
  type: 'HIGH' | 'LOW';
  label: 'HH' | 'HL' | 'LH' | 'LL' | 'SWING_HIGH' | 'SWING_LOW';
  price: number;
  timestamp: number;
  barIndex: number;
  confirmedAtTimestamp: number;
}

export interface StructureEvent {
  instrument: string;
  timeframe: string;
  eventType: 'BOS' | 'CHOCH' | 'MSS' | 'DISPLACEMENT';
  direction: 'BULLISH' | 'BEARISH';
  priceLevel: number;
  candleTimestamp: number;
  confirmationStatus: 'CONFIRMED';
  relatedSwingTimestamp?: number;
  metadata: Record<string, any>;
}

export interface MarketStructureResult {
  instrument: string;
  timeframe: string;
  trend: 'BULLISH' | 'BEARISH' | 'RANGING';
  swings: SwingPoint[];
  events: StructureEvent[];
  displacements: StructureEvent[];
  evaluatedAt: number;
}

export function detectMarketStructure(
  instrument: string,
  timeframe: string,
  rawCandles: ICandle[],
  leftBars: number = 3,
  rightBars: number = 3,
  nowMs: number = Date.now()
): MarketStructureResult {
  const { closed } = filterConfirmedClosedCandles(rawCandles, timeframe, nowMs);
  const swings: SwingPoint[] = [];
  const events: StructureEvent[] = [];
  const displacements: StructureEvent[] = [];

  if (closed.length < leftBars + rightBars + 2) {
    return { instrument, timeframe, trend: 'RANGING', swings, events, displacements, evaluatedAt: nowMs };
  }

  let lastHigh: number | null = null;
  let lastLow: number | null = null;

  for (let i = leftBars; i < closed.length - rightBars; i++) {
    const cur = closed[i];
    let isHigh = true;
    let isLow = true;
    for (let j = i - leftBars; j <= i + rightBars; j++) {
      if (j === i) continue;
      // Require strictly higher/lower on left so tied plateaus emit only the first bar and flat markets emit zero swings.
      if (j < i ? closed[j].high >= cur.high : closed[j].high > cur.high) isHigh = false;
      if (j < i ? closed[j].low <= cur.low : closed[j].low < cur.low) isLow = false;
    }

    const confirmedAtTimestamp = closed[i + rightBars].timestamp;
    if (isHigh) {
      const label = lastHigh === null ? 'SWING_HIGH' : cur.high > lastHigh ? 'HH' : 'LH';
      lastHigh = cur.high;
      swings.push({ type: 'HIGH', label, price: cur.high, timestamp: cur.timestamp, barIndex: i, confirmedAtTimestamp });
    }
    if (isLow) {
      const label = lastLow === null ? 'SWING_LOW' : cur.low > lastLow ? 'HL' : 'LL';
      lastLow = cur.low;
      swings.push({ type: 'LOW', label, price: cur.low, timestamp: cur.timestamp, barIndex: i, confirmedAtTimestamp });
    }
  }

  const atrSeries = calcAtrSeries(closed, 14);
  const latestAtr = atrSeries.length ? atrSeries[atrSeries.length - 1] : 0;

  let trend: 'BULLISH' | 'BEARISH' | 'RANGING' = 'RANGING';
  const highs = swings.filter(s => s.type === 'HIGH');
  const lows = swings.filter(s => s.type === 'LOW');
  const recentHigh = highs[highs.length - 1];
  const recentLow = lows[lows.length - 1];

  if (recentHigh && recentLow) {
    if (recentHigh.label === 'HH' && recentLow.label === 'HL') trend = 'BULLISH';
    else if (recentHigh.label === 'LH' && recentLow.label === 'LL') trend = 'BEARISH';
  }

  // Detect BOS / CHoCH / Displacement on confirmed closed candles using causal point-in-time ATR
  for (let i = Math.max(15, leftBars + rightBars); i < closed.length; i++) {
    const c = closed[i];
    const body = Math.abs(c.close - c.open);
    const atrIdx = i - 14;
    const barAtr = atrIdx >= 0 && atrIdx < atrSeries.length ? atrSeries[atrIdx] : 0;
    if (barAtr > 0 && body > 1.5 * barAtr) {
      displacements.push({
        instrument,
        timeframe,
        eventType: 'DISPLACEMENT',
        direction: c.close >= c.open ? 'BULLISH' : 'BEARISH',
        priceLevel: c.close,
        candleTimestamp: c.timestamp,
        confirmationStatus: 'CONFIRMED',
        metadata: { bodySize: Math.round(body * 1000) / 1000, atr: Math.round(barAtr * 1000) / 1000 },
      });
    }
  }

  const lastBar = closed[closed.length - 1];
  if (recentHigh && lastBar.close > recentHigh.price) {
    const isChoCh = trend === 'BEARISH';
    events.push({
      instrument,
      timeframe,
      eventType: isChoCh ? 'CHOCH' : 'BOS',
      direction: 'BULLISH',
      priceLevel: recentHigh.price,
      candleTimestamp: lastBar.timestamp,
      confirmationStatus: 'CONFIRMED',
      relatedSwingTimestamp: recentHigh.timestamp,
      metadata: { priorTrend: trend },
    });
  }
  if (recentLow && lastBar.close < recentLow.price) {
    const isChoCh = trend === 'BULLISH';
    events.push({
      instrument,
      timeframe,
      eventType: isChoCh ? 'CHOCH' : 'BOS',
      direction: 'BEARISH',
      priceLevel: recentLow.price,
      candleTimestamp: lastBar.timestamp,
      confirmationStatus: 'CONFIRMED',
      relatedSwingTimestamp: recentLow.timestamp,
      metadata: { priorTrend: trend },
    });
  }

  return {
    instrument,
    timeframe,
    trend,
    swings: swings.slice(-20),
    events: events.slice(-15),
    displacements: displacements.slice(-10),
    evaluatedAt: nowMs,
  };
}

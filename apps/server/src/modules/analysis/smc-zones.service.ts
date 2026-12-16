import { ICandle } from '../market/market.service';
import { filterConfirmedClosedCandles } from '../market/multi-timeframe.service';
import { calcAtrSeries } from './quant-indicators.service';

export interface PriceActionZone {
  id: string;
  kind: 'ORDER_BLOCK' | 'FVG' | 'INVERSE_FVG';
  direction: 'BULLISH' | 'BEARISH';
  high: number;
  low: number;
  creationTimestamp: number;
  sourceTimeframe: string;
  mitigationStatus: 'UNMITIGATED' | 'PARTIAL' | 'MITIGATED';
  mitigationPct: number;
  invalidated: boolean;
}

export interface SmcZonesResult {
  instrument: string;
  timeframe: string;
  orderBlocks: PriceActionZone[];
  fvgs: PriceActionZone[];
  premiumDiscount: {
    rangeHigh: number;
    rangeLow: number;
    equilibrium: number;
    currentZone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  } | null;
  evaluatedAt: number;
}

export function detectSmcZones(
  instrument: string,
  timeframe: string,
  rawCandles: ICandle[],
  nowMs: number = Date.now()
): SmcZonesResult {
  const { closed } = filterConfirmedClosedCandles(rawCandles, timeframe, nowMs);
  const orderBlocks: PriceActionZone[] = [];
  const fvgs: PriceActionZone[] = [];
  const atrSeries = calcAtrSeries(closed, 14);
  const atr = atrSeries.length ? atrSeries[atrSeries.length - 1] : 0;

  for (let i = 2; i < closed.length; i++) {
    const c0 = closed[i - 2];
    const c1 = closed[i - 1];
    const c2 = closed[i];

    // Bullish FVG: c2.low > c0.high
    if (c2.low > c0.high) {
      fvgs.push({
        id: `fvg_bull_${c1.timestamp}`,
        kind: 'FVG',
        direction: 'BULLISH',
        high: c2.low,
        low: c0.high,
        creationTimestamp: c1.timestamp,
        sourceTimeframe: timeframe,
        mitigationStatus: 'UNMITIGATED',
        mitigationPct: 0,
        invalidated: false,
      });
    }
    // Bearish FVG: c2.high < c0.low
    if (c2.high < c0.low) {
      fvgs.push({
        id: `fvg_bear_${c1.timestamp}`,
        kind: 'FVG',
        direction: 'BEARISH',
        high: c0.low,
        low: c2.high,
        creationTimestamp: c1.timestamp,
        sourceTimeframe: timeframe,
        mitigationStatus: 'UNMITIGATED',
        mitigationPct: 0,
        invalidated: false,
      });
    }

    // Order Blocks: opposing candle before displacement (> 1.2 * causal point-in-time ATR)
    const body1 = Math.abs(c1.close - c1.open);
    const atrIdx = (i - 1) - 14;
    const barAtr = atrIdx >= 0 && atrIdx < atrSeries.length ? atrSeries[atrIdx] : (atrSeries.length > 0 && i >= 14 ? atrSeries[Math.min(i - 14, atrSeries.length - 1)] : 0);
    if (barAtr > 0 && body1 > 1.2 * barAtr) {
      if (c1.close > c1.open && c0.close < c0.open) {
        orderBlocks.push({
          id: `ob_bull_${c0.timestamp}`,
          kind: 'ORDER_BLOCK',
          direction: 'BULLISH',
          high: c0.high,
          low: c0.low,
          creationTimestamp: c0.timestamp,
          sourceTimeframe: timeframe,
          mitigationStatus: 'UNMITIGATED',
          mitigationPct: 0,
          invalidated: false,
        });
      } else if (c1.close < c1.open && c0.close > c0.open) {
        orderBlocks.push({
          id: `ob_bear_${c0.timestamp}`,
          kind: 'ORDER_BLOCK',
          direction: 'BEARISH',
          high: c0.high,
          low: c0.low,
          creationTimestamp: c0.timestamp,
          sourceTimeframe: timeframe,
          mitigationStatus: 'UNMITIGATED',
          mitigationPct: 0,
          invalidated: false,
        });
      }
    }
  }

  // Evaluate mitigation on subsequent closed candles
  const updateMitigation = (zones: PriceActionZone[]) => {
    for (const z of zones) {
      const span = Math.max(0.0001, z.high - z.low);
      for (const bar of closed) {
        if (bar.timestamp <= z.creationTimestamp) continue;
        if (z.direction === 'BULLISH') {
          if (bar.close < z.low) {
            z.invalidated = true;
            z.mitigationStatus = 'MITIGATED';
            z.mitigationPct = 100;
            break;
          }
          if (bar.low <= z.high) {
            const pct = Math.min(100, Math.round(((z.high - Math.max(bar.low, z.low)) / span) * 100));
            z.mitigationPct = Math.max(z.mitigationPct, pct);
            z.mitigationStatus = z.mitigationPct >= 95 ? 'MITIGATED' : z.mitigationPct > 0 ? 'PARTIAL' : 'UNMITIGATED';
          }
        } else {
          if (bar.close > z.high) {
            z.invalidated = true;
            z.mitigationStatus = 'MITIGATED';
            z.mitigationPct = 100;
            break;
          }
          if (bar.high >= z.low) {
            const pct = Math.min(100, Math.round(((Math.min(bar.high, z.high) - z.low) / span) * 100));
            z.mitigationPct = Math.max(z.mitigationPct, pct);
            z.mitigationStatus = z.mitigationPct >= 95 ? 'MITIGATED' : z.mitigationPct > 0 ? 'PARTIAL' : 'UNMITIGATED';
          }
        }
      }
    }
  };

  updateMitigation(orderBlocks);
  updateMitigation(fvgs);

  let premiumDiscount = null;
  if (closed.length >= 20) {
    const win = closed.slice(-50);
    const rangeHigh = Math.max(...win.map(c => c.high));
    const rangeLow = Math.min(...win.map(c => c.low));
    const equilibrium = Math.round(((rangeHigh + rangeLow) / 2) * 1000) / 1000;
    const lastClose = closed[closed.length - 1].close;
    const currentZone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM' =
      lastClose > equilibrium ? 'PREMIUM' : lastClose < equilibrium ? 'DISCOUNT' : 'EQUILIBRIUM';
    premiumDiscount = { rangeHigh, rangeLow, equilibrium, currentZone };
  }

  return {
    instrument,
    timeframe,
    orderBlocks: orderBlocks.slice(-10),
    fvgs: fvgs.slice(-12),
    premiumDiscount,
    evaluatedAt: nowMs,
  };
}

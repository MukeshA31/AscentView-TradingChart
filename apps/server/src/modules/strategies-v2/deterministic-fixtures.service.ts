import { ICandle } from '../market/market.service';
import { OptionChainSlice, OptionContractQuote } from './strategy-v2.types';

function mkCandle(ts: number, o: number, h: number, l: number, c: number, v = 15000): ICandle {
  return {
    timestamp: ts,
    open: Number(o.toFixed(4)),
    high: Number(h.toFixed(4)),
    low: Number(l.toFixed(4)),
    close: Number(c.toFixed(4)),
    volume: v
  };
}

// 1. RSI(2) Mean Reversion Fixture: strong uptrend above SMA200 with sharp 2-day pullback then snapback
export function buildRsi2FixtureCandles(inUptrend = true): ICandle[] {
  const base = Date.UTC(2025, 0, 1, 9, 30, 0);
  const candles: ICandle[] = [];
  let price = 100;
  for (let i = 0; i < 250; i++) {
    const ts = base + i * 86_400_000;
    const trendStep = inUptrend ? 0.35 : -0.25;
    let delta = trendStep + Math.sin(i * 0.2) * 0.25;
    if (i === 218 || i === 219 || i === 234 || i === 235) {
      delta = -2.4; // sharp oversold dip
    } else if (i === 220 || i === 221 || i === 236 || i === 237) {
      delta = 2.8; // quick mean reversion snapback
    }
    const open = price;
    const close = Math.max(20, open + delta);
    candles.push(mkCandle(ts, open, Math.max(open, close) + 0.6, Math.min(open, close) - 0.6, close, 50_000));
    price = close;
  }
  return candles;
}

// 2. Tight-Target Scalping Fixture (EMA20 uptrend pullbacks + volatile stops)
export function buildScalpingFixtureCandles(): ICandle[] {
  const base = Date.UTC(2026, 2, 10, 9, 15, 0);
  const candles: ICandle[] = [];
  let price = 500;
  for (let i = 0; i < 120; i++) {
    const ts = base + i * 5 * 60_000;
    const cycle = i % 10;
    let d = 0.6;
    if (cycle === 5) d = -1.2;
    if (cycle === 6) d = 1.4;
    const o = price;
    const c = o + d;
    candles.push(mkCandle(ts, o, Math.max(o, c) + 0.9, Math.min(o, c) - 0.9, c, 25_000));
    price = c;
  }
  return candles;
}

// 3. Grid / Martingale Research Fixture (oscillating vs persistent downtrend crash)
export function buildGridFixtureCandles(mode: 'OSCILLATING' | 'CRASH_TREND'): ICandle[] {
  const base = Date.UTC(2026, 3, 1, 0, 0, 0);
  const candles: ICandle[] = [];
  let price = 100;
  for (let i = 0; i < 90; i++) {
    const ts = base + i * 3600_000;
    const d = mode === 'OSCILLATING' ? Math.sin(i * 0.7) * 2.2 : -1.15 + Math.sin(i * 0.3) * 0.25;
    const o = price;
    const c = Math.max(25, price + d);
    candles.push(mkCandle(ts, o, Math.max(o, c) + 0.8, Math.min(o, c) - 0.8, c, 40_000));
    price = c;
  }
  return candles;
}

// 4. Pairs Statistical Arbitrage Synchronized Fixture
export function buildPairsFixtureCandles(): { candlesA: ICandle[]; candlesB: ICandle[] } {
  const base = Date.UTC(2026, 1, 1, 9, 30, 0);
  const candlesA: ICandle[] = [];
  const candlesB: ICandle[] = [];
  for (let i = 0; i < 160; i++) {
    const ts = base + i * 3600_000;
    const factor = 100 + i * 0.15 + Math.sin(i * 0.12) * 3;
    let spreadNoise = Math.sin(i * 0.45) * 0.35;
    if (i >= 95 && i <= 102) spreadNoise += 3.8; // +Z divergence -> short spread
    if (i >= 120 && i <= 126) spreadNoise -= 3.8; // -Z divergence -> long spread
    const pA = factor * 1.2 + spreadNoise;
    const pB = factor;
    candlesA.push(mkCandle(ts, pA - 0.2, pA + 0.5, pA - 0.5, pA, 30_000));
    candlesB.push(mkCandle(ts, pB - 0.2, pB + 0.4, pB - 0.4, pB, 30_000));
  }
  return { candlesA, candlesB };
}

// 5. VWAP / Bollinger Range Reversion Fixture
export function buildVwapBollingerFixtureCandles(): ICandle[] {
  const base = Date.UTC(2026, 2, 12, 9, 15, 0);
  const candles: ICandle[] = [];
  for (let i = 0; i < 100; i++) {
    const ts = base + i * 5 * 60_000;
    let close = 250 + Math.sin(i * 0.5) * 2.5;
    if (i === 48 || i === 74) close = 242.5; // lower band extreme
    if (i === 49 || i === 75) close = 246.8; // closes back inside band
    const open = i === 49 || i === 75 ? 243.0 : close - 0.3;
    candles.push(mkCandle(ts, open, Math.max(open, close) + 0.6, Math.min(open, close) - 0.6, close, 20_000));
  }
  return candles;
}

// 6. Trend Pullback Fixture
export function buildTrendPullbackFixtureCandles(): ICandle[] {
  const base = Date.UTC(2026, 0, 5, 9, 15, 0);
  const candles: ICandle[] = [];
  let price = 300;
  for (let i = 0; i < 240; i++) {
    const ts = base + i * 15 * 60_000;
    let d = 0.45;
    if (i >= 210 && i <= 214) d = -1.6; // controlled pullback to EMA20/50
    if (i === 215 || i === 225) d = 2.1; // bullish resume
    const o = price;
    const c = o + d;
    candles.push(mkCandle(ts, o, Math.max(o, c) + 0.7, Math.min(o, c) - 0.7, c, 35_000));
    price = c;
  }
  return candles;
}

// 7. Liquidity Sweep + Order Block Reversal Fixture (zero future leakage test)
export function buildLiquiditySweepFixtureCandles(): ICandle[] {
  const base = Date.UTC(2026, 3, 2, 9, 15, 0);
  const candles: ICandle[] = [];
  let p = 1000;
  for (let i = 0; i < 95; i++) {
    const ts = base + i * 15 * 60_000;
    let o = p;
    let c = p + Math.sin(i * 0.4) * 2;
    let h = Math.max(o, c) + 1.5;
    let l = Math.min(o, c) - 1.5;
    if (i === 55) l = Math.min(o, c) - 8; // swing low established
    if (i === 72) {
      l = candles[55].low - 3.5; // sweep below confirmed prior low
      c = candles[55].low + 1.5; // reclaim above swept low
      h = c + 2;
    }
    if (i === 73) {
      o = c;
      c = o + 9.5; // strong displacement
      h = c + 1;
      l = o - 0.5;
    }
    candles.push(mkCandle(ts, o, h, l, c, 60_000));
    p = c;
  }
  return candles;
}

// 8. Breakout Fixture
export function buildBreakoutFixtureCandles(): ICandle[] {
  const base = Date.UTC(2026, 3, 5, 9, 15, 0);
  const candles: ICandle[] = [];
  let p = 200;
  for (let i = 0; i < 80; i++) {
    const ts = base + i * 15 * 60_000;
    let o = p;
    let c = i < 45 ? 200 + Math.sin(i * 0.6) * 1.2 : o + 1.8;
    const vol = i < 45 ? 12_000 : 38_000;
    candles.push(mkCandle(ts, o, Math.max(o, c) + 0.8, Math.min(o, c) - 0.8, c, vol));
    p = c;
  }
  return candles;
}

// 9. Synthetic Historical Option Chain Fixture (Short Premium & Wheel)
function buildContractsForSlice(underlying: string, underlyingPrice: number, dte: number, expiryDate: string, ivBase: number, spreadPct: number): OptionContractQuote[] {
  const lotSize = underlying.includes('NIFTY') ? 25 : 100;
  const step = underlying.includes('NIFTY') ? 100 : 5;
  const centerStrike = Math.round(underlyingPrice / step) * step;
  const contracts: OptionContractQuote[] = [];
  for (let k = -12; k <= 12; k++) {
    const strike = centerStrike + k * step;
    const distPct = (strike - underlyingPrice) / underlyingPrice;
    const timeFactor = Math.sqrt(Math.max(dte, 1) / 365);

    const callDelta = Math.max(0.03, Math.min(0.95, 0.5 - distPct * 9.5));
    const callIntr = Math.max(0, underlyingPrice - strike);
    const callExtr = Math.max(0.35, underlyingPrice * ivBase * timeFactor * 0.38 * Math.exp(-260 * distPct * distPct));
    const callMid = Number((callIntr + callExtr).toFixed(2));
    const halfSpreadC = Math.max(0.05, callMid * (spreadPct / 200));

    contracts.push({
      symbol: `${underlying}-${expiryDate}-${strike}CE`,
      underlying,
      expiry: expiryDate,
      dte,
      strike,
      right: 'CALL',
      bid: Number(Math.max(0.05, callMid - halfSpreadC).toFixed(2)),
      ask: Number((callMid + halfSpreadC).toFixed(2)),
      mid: callMid,
      delta: Number(callDelta.toFixed(3)),
      iv: ivBase,
      lotSize
    });

    const putDelta = -Math.max(0.03, Math.min(0.95, 0.5 + distPct * 9.5));
    const putIntr = Math.max(0, strike - underlyingPrice);
    const putExtr = Math.max(0.35, underlyingPrice * ivBase * timeFactor * 0.4 * Math.exp(-260 * distPct * distPct));
    const putMid = Number((putIntr + putExtr).toFixed(2));
    const halfSpreadP = Math.max(0.05, putMid * (spreadPct / 200));

    contracts.push({
      symbol: `${underlying}-${expiryDate}-${strike}PE`,
      underlying,
      expiry: expiryDate,
      dte,
      strike,
      right: 'PUT',
      bid: Number(Math.max(0.05, putMid - halfSpreadP).toFixed(2)),
      ask: Number((putMid + halfSpreadP).toFixed(2)),
      mid: putMid,
      delta: Number(putDelta.toFixed(3)),
      iv: ivBase,
      lotSize
    });
  }
  return contracts;
}

export function buildSyntheticOptionChainSeries(
  underlying = 'NIFTY',
  scenario: 'NORMAL_EXPIRY' | 'CRASH_ASSIGNMENT' | 'WIDE_SPREAD' = 'NORMAL_EXPIRY'
): OptionChainSlice[] {
  const baseTs = Date.UTC(2026, 0, 2, 9, 15, 0);
  const startPrice = underlying.includes('NIFTY') ? 24000 : 180;
  const settlementType: 'CASH_EUROPEAN' | 'PHYSICAL_EQUITY' = underlying.includes('NIFTY') ? 'CASH_EUROPEAN' : 'PHYSICAL_EQUITY';
  const slices: OptionChainSlice[] = [];

  for (let cycle = 0; cycle < 3; cycle++) {
    const expiryDate = new Date(baseTs + (cycle * 35 + 35) * 86_400_000).toISOString().slice(0, 10);
    for (let day = 0; day <= 35; day += 7) {
      const ts = baseTs + (cycle * 35 + day) * 86_400_000;
      let price = startPrice * (1 + Math.sin((cycle * 35 + day) * 0.08) * 0.02);
      if (scenario === 'CRASH_ASSIGNMENT' && cycle === 1 && day >= 21) {
        price = startPrice * 0.86; // drops below short put strike for assignment/max-loss test
      }
      const dte = Math.max(0, 35 - day);
      const spreadPct = scenario === 'WIDE_SPREAD' ? 35 : 3;
      const iv = scenario === 'CRASH_ASSIGNMENT' ? 0.28 : 0.16;
      slices.push({
        timestamp: ts,
        underlyingPrice: Number(price.toFixed(2)),
        expiryDate,
        dte,
        isSynthetic: true,
        settlementType,
        contracts: buildContractsForSlice(underlying, price, dte, expiryDate, iv, spreadPct)
      });
    }
  }
  return slices;
}

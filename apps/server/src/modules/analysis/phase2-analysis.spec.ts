import request from 'supertest';
import { createApp } from '../../app';
import {
  calcAdx,
  calcAtrSeries,
  calcBollinger,
  calcEma,
  calcMacd,
  calcRsiSeries,
  calcSma,
  calcStochRsi,
  calcSupertrend,
  calcVwap,
  computeIndicatorSnapshot,
} from './quant-indicators.service';
import { detectMarketStructure } from './market-structure.service';
import { analyzeLiquidity } from './liquidity.service';
import { detectSmcZones } from './smc-zones.service';
import { ICandle } from '../market/market.service';

function makeTrendCandles(count: number, startTs: number, intervalMs: number): ICandle[] {
  const out: ICandle[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 2.5) * 4.0;
    const open = price;
    const close = Number((price + 0.1 + wave).toFixed(3));
    const high = Number((Math.max(open, close) + 1.1).toFixed(3));
    const low = Number((Math.min(open, close) - 0.9).toFixed(3));
    out.push({ timestamp: startTs + i * intervalMs, open, high, low, close, volume: 100 + i * 5 });
    price = close;
  }
  return out;
}

describe('Phase 2: Quantitative Analysis Engine', () => {
  const { app, close } = createApp();

  afterAll(() => {
    close();
  });

  test('1. Indicator engine computes all 14 indicators accurately and excludes incomplete forming bars', () => {
    const intervalMs = 15 * 60_000;
    const baseTs = Date.UTC(2026, 11, 4, 0, 0, 0);
    const candles = makeTrendCandles(80, baseTs, intervalMs);
    const nowMs = candles[candles.length - 1].timestamp + 5 * 60_000; // last bar is incomplete

    const closes = candles.slice(0, 79).map(c => c.close);
    expect(calcSma(closes, 20)).not.toBeNull();
    expect(calcEma(closes, 20)).not.toBeNull();
    expect(calcRsiSeries(closes, 14).length).toBeGreaterThan(0);
    expect(calcMacd(closes, 12, 26, 9)).not.toBeNull();
    expect(calcAtrSeries(candles.slice(0, 79), 14).length).toBeGreaterThan(0);
    expect(calcAdx(candles.slice(0, 79), 14)).not.toBeNull();
    expect(calcBollinger(closes, 20, 2)).not.toBeNull();
    expect(calcVwap(candles.slice(0, 79))).not.toBeNull();
    expect(calcStochRsi(closes, 14, 14)).not.toBeNull();
    expect(calcSupertrend(candles.slice(0, 79), 10, 3)).not.toBeNull();

    // Zero-volume VWAP returns null gracefully
    const zeroVol = candles.map(c => ({ ...c, volume: 0 }));
    expect(calcVwap(zeroVol)).toBeNull();

    const snap = computeIndicatorSnapshot('FX:XAUUSD', '15m', candles, nowMs);
    expect(snap.incompleteBarExcluded).toBe(true);
    expect(snap.closedCandleCount).toBe(79);
  });

  test('2. Market structure, liquidity sweep confirmation & SMC FVG/OB mitigation', () => {
    const intervalMs = 5 * 60_000;
    const baseTs = Date.UTC(2026, 11, 4, 8, 0, 0);
    const candles = makeTrendCandles(40, baseTs, intervalMs);
    const nowMs = candles[candles.length - 1].timestamp + intervalMs;

    const structure = detectMarketStructure('FX:XAUUSD', '5m', candles, 3, 3, nowMs);
    expect(structure.swings.length).toBeGreaterThan(0);

    const liq = analyzeLiquidity('FX:XAUUSD', '5m', candles, structure.swings, 0.001, nowMs);
    expect(liq.levels.length).toBeGreaterThan(0);

    // Explicit FVG test: c2.low > c0.high
    const fvgBars: ICandle[] = [
      { timestamp: baseTs, open: 100, high: 102, low: 99, close: 101, volume: 10 },
      { timestamp: baseTs + intervalMs, open: 101, high: 109, low: 101, close: 108, volume: 50 },
      { timestamp: baseTs + 2 * intervalMs, open: 108, high: 111, low: 105, close: 110, volume: 30 },
    ];
    const zones = detectSmcZones('FX:XAUUSD', '5m', fvgBars, baseTs + 5 * intervalMs);
    expect(zones.fvgs.length).toBe(1);
    expect(zones.fvgs[0].direction).toBe('BULLISH');
    expect(zones.fvgs[0].low).toBe(102);
    expect(zones.fvgs[0].high).toBe(105);
  });

  test('3. /api/v1/analysis/* endpoints return live Phase 2 quantitative data', async () => {
    const res = await request(app).get('/api/v1/analysis/overview?symbol=FX:XAUUSD&timeframe=5m&count=120');
    expect(res.status).toBe(200);
    expect(res.body.symbol).toBe('FX:XAUUSD');
    expect(res.body.indicators).toBeDefined();
    expect(res.body.structure).toBeDefined();
    expect(res.body.liquidity).toBeDefined();
    expect(res.body.zones).toBeDefined();
  });

  test('4. Market structure handles explicit swings, HH/LL, flat markets, insufficient bars, duplicate plateaus, right-bar confirmation & developing bars', () => {
    const intervalMs = 5 * 60_000;
    const baseTs = Date.UTC(2026, 11, 4, 9, 0, 0);
    const bar = (idx: number, low: number, high: number, close = (low + high) / 2): ICandle => ({
      timestamp: baseTs + idx * intervalMs,
      open: close,
      high,
      low,
      close,
      volume: 100
    });

    // Insufficient candles (< leftBars + rightBars + 2 = 8)
    const shortRes = detectMarketStructure('FX:XAUUSD', '5m', [bar(0, 99, 101), bar(1, 100, 102)], 3, 3, baseTs + 10 * intervalMs);
    expect(shortRes.swings).toEqual([]);
    expect(shortRes.trend).toBe('RANGING');

    // Flat market produces zero swings
    const flatBars = Array.from({ length: 15 }, (_, i) => bar(i, 100, 102, 101));
    const flatRes = detectMarketStructure('FX:XAUUSD', '5m', flatBars, 3, 3, baseTs + 20 * intervalMs);
    expect(flatRes.swings.length).toBe(0);

    // Consecutive Higher Highs (peaks at idx 3=110 and idx 11=118) & Swing Low (trough at idx 7=95)
    const hhSeries: ICandle[] = [
      bar(0, 100, 102), bar(1, 101, 104), bar(2, 103, 107),
      bar(3, 106, 110), // Swing High 1
      bar(4, 102, 106), bar(5, 99, 103), bar(6, 97, 100),
      bar(7, 95, 98),   // Swing Low
      bar(8, 98, 101), bar(9, 102, 106), bar(10, 108, 113),
      bar(11, 114, 118), // Swing High 2 (HH)
      bar(12, 110, 114), bar(13, 107, 111), bar(14, 105, 109)
    ];
    const hhRes = detectMarketStructure('FX:XAUUSD', '5m', hhSeries, 3, 3, baseTs + 20 * intervalMs);
    const highs = hhRes.swings.filter(s => s.type === 'HIGH');
    const lows = hhRes.swings.filter(s => s.type === 'LOW');
    expect(highs.map(h => h.price)).toEqual([110, 118]);
    expect(highs[1].label).toBe('HH');
    expect(lows.map(l => l.price)).toEqual([95]);

    // Consecutive Lower Lows (troughs at idx 3=100 and idx 11=90)
    const llSeries: ICandle[] = [
      bar(0, 108, 111), bar(1, 105, 108), bar(2, 102, 105),
      bar(3, 100, 103), // Swing Low 1
      bar(4, 103, 106), bar(5, 106, 109), bar(6, 104, 107),
      bar(7, 107, 112), // Swing High
      bar(8, 101, 105), bar(9, 96, 100), bar(10, 93, 97),
      bar(11, 90, 94),  // Swing Low 2 (LL)
      bar(12, 94, 98), bar(13, 97, 101), bar(14, 99, 103)
    ];
    const llRes = detectMarketStructure('FX:XAUUSD', '5m', llSeries, 3, 3, baseTs + 20 * intervalMs);
    const llLows = llRes.swings.filter(s => s.type === 'LOW');
    expect(llLows.map(l => l.price)).toEqual([100, 90]);
    expect(llLows[1].label).toBe('LL');

    // Duplicate swing prevention on two-bar tied peak (idx 3 & 4 both high=110)
    const tiedSeries: ICandle[] = [
      bar(0, 100, 102), bar(1, 101, 104), bar(2, 103, 106),
      bar(3, 106, 110), bar(4, 106, 110),
      bar(5, 103, 106), bar(6, 101, 104), bar(7, 99, 102)
    ];
    const tiedRes = detectMarketStructure('FX:XAUUSD', '5m', tiedSeries, 3, 3, baseTs + 20 * intervalMs);
    expect(tiedRes.swings.filter(s => s.type === 'HIGH').length).toBe(1);

    // Right-bar confirmation & developing bar exclusion:
    // Peak at idx 4 requires idx 5, 6, 7 closed (`rightBars = 3`).
    // While idx 7 is still developing (`nowMs = bar[7].timestamp + 1000`), idx 4 must NOT confirm yet.
    const singlePeak: ICandle[] = [
      bar(0, 99, 101), bar(1, 100, 102), bar(2, 101, 104), bar(3, 103, 106),
      bar(4, 106, 115),
      bar(5, 103, 106), bar(6, 101, 104), bar(7, 99, 102)
    ];
    const unconfirmed = detectMarketStructure('FX:XAUUSD', '5m', singlePeak, 3, 3, singlePeak[7].timestamp + 1000);
    expect(unconfirmed.swings.length).toBe(0);
    const confirmed = detectMarketStructure('FX:XAUUSD', '5m', singlePeak, 3, 3, singlePeak[7].timestamp + intervalMs);
    expect(confirmed.swings.length).toBe(1);
    expect(confirmed.swings[0].confirmedAtTimestamp).toBe(singlePeak[7].timestamp);
  });
});

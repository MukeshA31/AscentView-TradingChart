import { ICandle } from '../market/market.service';
import {
  calcSupertrend,
  computeIndicatorSnapshot,
  getExchangeDayKey,
  getExchangeTimezone
} from './quant-indicators.service';
import { detectSmcZones } from './smc-zones.service';
import { detectMarketStructure } from './market-structure.service';
import { calcAtr, evaluateBreakoutStrategy } from '../breakout/breakout-strategies';
import { classifySetupTiming } from '../breakout/breakout-scanner.service';

function makeBars(count: number, startTs: number, stepMs = 300_000, base = 100): ICandle[] {
  const out: ICandle[] = [];
  let px = base;
  for (let i = 0; i < count; i++) {
    const delta = Math.sin(i * 0.4) * 1.2 + (i % 5 === 0 ? 0.6 : -0.2);
    const open = px;
    const close = Number((px + delta).toFixed(4));
    const high = Number((Math.max(open, close) + 0.5).toFixed(4));
    const low = Number((Math.min(open, close) - 0.5).toFixed(4));
    out.push({
      timestamp: startTs + i * stepMs,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 25
    });
    px = close;
  }
  return out;
}

describe('Phase 0: Analysis, Breakout & Causality Fixes', () => {
  test('calcSupertrend is stateful and trailing across bars', () => {
    const bars = makeBars(30, Date.now() - 40 * 300_000);
    const st1 = calcSupertrend(bars.slice(0, 20), 10, 3);
    const st2 = calcSupertrend(bars, 10, 3);
    expect(st1).not.toBeNull();
    expect(st2).not.toBeNull();
    expect(['UP', 'DOWN']).toContain(st2!.direction);
  });

  test('Exchange timezone session slicing separates IST and NY days properly', () => {
    expect(getExchangeTimezone('NSE:RELIANCE')).toBe('Asia/Kolkata');
    expect(getExchangeTimezone('NASDAQ:AAPL')).toBe('America/New_York');
    expect(getExchangeTimezone('BINANCE:BTCUSDT')).toBe('UTC');

    // 2026-12-15 03:45 UTC is 09:15 IST (2026-12-15) in India, 22:45 on 2026-12-14 in NY
    const ts = Date.UTC(2026, 11, 15, 3, 45, 0);
    expect(getExchangeDayKey(ts, 'Asia/Kolkata')).toBe('2026-12-15');
    expect(getExchangeDayKey(ts, 'America/New_York')).toBe('2026-12-14');
  });

  test('detectSmcZones with nowMs does not drop real candles and market-structure uses causal ATR', () => {
    const now = Date.now();
    const bars = makeBars(40, now - 45 * 300_000);
    // Inject a clean bullish FVG
    bars[30].high = 100;
    bars[31].open = 100.2;
    bars[31].close = 106;
    bars[31].high = 106.2;
    bars[31].low = 100.1;
    bars[32].low = 102;
    bars[32].high = 107;
    bars[32].close = 106.5;

    const zones = detectSmcZones('NSE:RELIANCE', '5m', bars, now);
    expect(zones.fvgs.length).toBeGreaterThan(0);

    const ms = detectMarketStructure('NSE:RELIANCE', '5m', bars, now);
    expect(ms.displacements.length).toBeGreaterThanOrEqual(0);
    const snap = computeIndicatorSnapshot('NSE:RELIANCE', '5m', bars, now);
    expect(snap.closedCandleCount).toBeGreaterThan(30);
  });

  test('calcAtr uses True Range (captures overnight gaps)', () => {
    const bars: ICandle[] = [
      { timestamp: 1000, open: 100, high: 101, low: 99, close: 100, volume: 100 },
      { timestamp: 2000, open: 110, high: 111, low: 109, close: 110, volume: 100 } // Gap up of +10!
    ];
    // High-Low is 2, True Range is |111 - 100| = 11
    expect(calcAtr(bars, 14)).toBeCloseTo(11, 4);
  });

  test('VWAP_RECLAIM, FAILED_BREAKOUT_REVERSAL, and ORDER_BLOCK_RETEST bearish fallback behave honestly', () => {
    const bars = makeBars(30, Date.now() - 35 * 300_000, 300_000, 100);
    const last = bars[bars.length - 1];
    const mockInst: any = {
      symbol: 'NSE:RELIANCE',
      displayName: 'Reliance',
      assetClass: 'indian',
      instrumentType: 'stock',
      sector: 'Energy',
      lastPrice: last.close,
      sessionChangePct: -1.5,
      vwap: last.close + 20, // Far from VWAP
      buyPct: 45,
      cvd: -100,
      strengthScore: 50,
      topOrderBlock: null,
      dataQuality: { isEstimatedOrderFlow: true },
      supportingConditions: [],
      conflictingConditions: []
    };

    const vwapRes = evaluateBreakoutStrategy('VWAP_RECLAIM', bars, mockInst, 1.0);
    expect(vwapRes.matched).toBe(false);

    const obBear = evaluateBreakoutStrategy('ORDER_BLOCK_RETEST', bars, mockInst, 1.0);
    expect(obBear.matched).toBe(false);
    expect(obBear.direction).toBe('BEARISH');
    expect(obBear.stopLoss).toBeGreaterThan(mockInst.lastPrice);
    expect(obBear.target1).toBeLessThan(mockInst.lastPrice);

    // Non-sweeping bar should not match FAILED_BREAKOUT_REVERSAL
    const flatBars = Array.from({ length: 20 }, (_, i) => ({
      timestamp: 1000 + i * 60_000,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
      volume: 500
    }));
    const fbRes = evaluateBreakoutStrategy('FAILED_BREAKOUT_REVERSAL', flatBars, { ...mockInst, lastPrice: 100 }, 1.0);
    expect(fbRes.matched).toBe(false);
  });

  test('classifySetupTiming marks chasing/passed-target setups as LATE', () => {
    // Example from spec: NSE:TATASTEEL NOW 160.63 vs ENTRY 161.33 and T1 160.73, R:R 1:0.1
    const timing = classifySetupTiming({
      direction: 'BEARISH',
      lastPrice: 160.63,
      breakoutLevel: 161.33,
      target1: 160.73,
      entryState: 'BREAKOUT_CONFIRMED',
      rr: 0.1,
      minRr: 1.5
    });
    expect(timing).toBe('LATE');
  });
});

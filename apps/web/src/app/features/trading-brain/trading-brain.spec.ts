import { ICandle } from '../chart/models/chart-models';
import { detectChartPatterns, detectWindowedSrZones } from './chart-pattern-detector';
import { analyzeTradingBrain, buildTradePlan, updateTrailingSl } from './trading-brain-engine';
import { computeOptionsPayoff, recommendStrategies } from './options-payoff';

function makeBars(closes: number[], startMs = Date.parse('2026-12-20T04:00:00Z'), stepMs = 15 * 60_000): ICandle[] {
  return closes.map((c, i) => ({
    timestamp: startMs + i * stepMs,
    open: i > 0 ? closes[i - 1] : c,
    high: c + 1.5,
    low: c - 1.5,
    close: c,
    volume: 1000 + i * 10,
  }));
}

describe('Trading Brain Chart Patterns, 1D/2D S/R & Trailing SL', () => {
  test('detects geometric Double Top (M) chart pattern with neckline & target geometry', () => {
    const closes = [
      100, 102, 105, 108, 112, 116, 120, 117, 113, 109,
      106, 104, 106, 110, 114, 118, 120, 116, 112, 108,
      105, 103, 102, 101,
    ];
    const bars = makeBars(closes);
    const patterns = detectChartPatterns(bars);
    const dt = patterns.find((p) => p.kind === 'DOUBLE_TOP');
    expect(dt).toBeDefined();
    expect(dt!.bias).toBe('BEARISH');
    expect(dt!.lines.length).toBeGreaterThanOrEqual(4);
    expect(dt!.keyPoints.map((k) => k.label)).toEqual(['T1', 'NL', 'T2']);
    expect(dt!.targetPrice2).toBeLessThan(dt!.targetPrice1);
  });

  test('detects geometric Double Bottom (W) chart pattern', () => {
    const closes = [
      120, 117, 113, 109, 105, 101, 98, 102, 106, 110,
      113, 115, 111, 107, 103, 100, 98.2, 102, 106, 111,
      114, 116, 117, 118,
    ];
    const bars = makeBars(closes);
    const patterns = detectChartPatterns(bars);
    const db = patterns.find((p) => p.kind === 'DOUBLE_BOTTOM');
    expect(db).toBeDefined();
    expect(db!.bias).toBe('BULLISH');
    expect(db!.targetPrice2).toBeGreaterThan(db!.targetPrice1);
  });

  test('detectWindowedSrZones strictly limits S/R window to last 1 day vs 2 days', () => {
    // 3 days of 15m bars (25 bars/day = 75 bars)
    const bars: ICandle[] = [];
    for (let d = 0; d < 3; d++) {
      const dayStart = Date.parse(`2026-12-1${8 + d}T04:00:00Z`);
      for (let b = 0; b < 25; b++) {
        const wave = Math.sin(b * 0.7) * 5 + d * 2;
        const p = 100 + wave;
        bars.push({
          timestamp: dayStart + b * 15 * 60_000,
          open: p - 0.5,
          high: p + 1.5,
          low: p - 1.5,
          close: p,
          volume: 1000,
        });
      }
    }
    const sr1 = detectWindowedSrZones(bars, 1, '15m');
    const sr2 = detectWindowedSrZones(bars, 2, '15m');
    expect(sr1.windowStartIndex).toBe(50);
    expect(sr2.windowStartIndex).toBe(25);
    expect(sr1.zones.length).toBeGreaterThan(0);
    expect(sr1.zones.some((z) => z.tier === 'MAIN')).toBe(true);
    expect(sr1.zones.every((z) => z.windowStartIndex === 50)).toBe(true);
  });

  test('Trailing SL ratchets strictly favorably on LONG and moves to breakeven at TP1', () => {
    const bars = makeBars([100, 101, 102, 101.5, 102.5, 103, 104, 103.5, 105, 106, 107, 108, 109, 110, 111]);
    let plan = buildTradePlan({
      symbol: 'NSE:RELIANCE',
      side: 'LONG',
      entry: 100,
      initialStopLoss: 96,
      tp1: 106,
      tp2: 112,
      atr: 2,
    });
    const cfg = { enabled: true, mode: 'ATR' as const, atrMultiplier: 1.5, percentTrail: 0.5, moveToBreakevenAtTp1: true };

    plan = updateTrailingSl(plan, 104, bars, cfg);
    expect(plan.trailingStopLoss).toBeGreaterThan(96);
    const slAfterPeak = plan.trailingStopLoss;

    // Pullback should NEVER loosen SL
    plan = updateTrailingSl(plan, 102.5, bars, cfg);
    expect(plan.trailingStopLoss).toBe(slAfterPeak);

    // Hit TP1 -> moves to at least breakeven
    plan = updateTrailingSl(plan, 106.5, bars, cfg);
    expect(plan.tp1Hit).toBe(true);
    expect(plan.trailingStopLoss).toBeGreaterThanOrEqual(100);
    expect(plan.lockedRMultiple).toBeGreaterThanOrEqual(0);
  });

  test('analyzeTradingBrain produces full confluence, vault nodes, sizing & options fit', () => {
    const bars = makeBars(Array.from({ length: 45 }, (_, i) => 100 + i * 0.6 + Math.sin(i) * 1.5));
    const res = analyzeTradingBrain(bars, { symbol: 'FX:XAUUSD', timeframe: '15m', srWindowDays: 1, capital: 100000, riskPct: 2 });
    expect(res.ready).toBe(true);
    expect(res.confluenceScore).toBeGreaterThanOrEqual(0);
    expect(res.vaultNodes.length).toBeGreaterThan(10);
    expect(res.suggestedLevels.tp2).toBeDefined();
    expect(res.positionSizing.maxLoss).toBe(2000);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  test('computes Options Payoff & Bias x IV Regime recommendations accurately', () => {
    const rec = recommendStrategies('NEUTRAL', 'HIGH');
    expect(rec.some(s => s.id === 'iron_condor')).toBe(true);

    const spread = computeOptionsPayoff({
      strategyId: 'bull_call_spread',
      spot: 24100,
      strike1: 24000,
      strike2: 24200,
      netPremium: 75,
      lotSize: 25,
    });
    expect(spread.maxProfit).toBe(3125);
    expect(spread.maxLoss).toBe(1875);
    expect(spread.breakEvens).toEqual([24075]);
    expect(spread.svgPath.startsWith('M')).toBe(true);
  });
});

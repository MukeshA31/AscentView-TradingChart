import { detectMarketRegime } from './regime-detector.service';
import { computeConfluenceScore } from './confluence-engine.service';
import { checkRateLimit, validateCopilotResponse } from './ai-intelligence.service';
import { IndicatorSnapshot } from '../analysis/quant-indicators.service';
import { MarketStructureResult } from '../analysis/market-structure.service';

function mockIndicators(overrides: Partial<IndicatorSnapshot> = {}): IndicatorSnapshot {
  return {
    symbol: 'XAUUSD',
    timeframe: '15m',
    evaluatedAt: Date.now(),
    closedCandleCount: 100,
    lastClosedTimestamp: Date.now() - 60_000,
    incompleteBarExcluded: true,
    ema: { '9': 2010, '20': 2005, '50': 1995, '100': 1980, '200': 1960 },
    sma: { '20': 2004, '50': 1994, '100': 1980, '200': 1960 },
    rsi14: 62,
    macd: { macd: 2.1, signal: 1.5, histogram: 0.6 },
    atr14: 5.0,
    adx14: 28,
    bollinger20: { upper: 2020, middle: 2005, lower: 1990 },
    vwap: 2002,
    stochRsi: { k: 70, d: 65 },
    supertrend: { value: 1995, direction: 'UP' },
    pivots: { p: 2000, r1: 2010, r2: 2020, s1: 1990, s2: 1980 },
    levels: { pdh: 2015, pdl: 1985, pwh: 2030, pwl: 1970, sessionHigh: 2012, sessionLow: 1992 },
    ...overrides
  };
}

function mockStructure(trend: 'BULLISH' | 'BEARISH' | 'RANGING' = 'BULLISH'): MarketStructureResult {
  return {
    instrument: 'XAUUSD',
    timeframe: '15m',
    trend,
    swings: [],
    events: [{ type: 'BOS', direction: 'BULLISH', price: 2008, timestamp: Date.now() - 60_000 }],
    displacements: [],
    evaluatedAt: Date.now()
  } as any;
}

describe('Phase 4: AI Market Intelligence & Copilot', () => {
  test('classifies Bullish trend regime when ADX >= 25, EMA20 > EMA50, and structure is BULLISH', () => {
    const res = detectMarketRegime('XAUUSD', '15m', mockIndicators(), mockStructure('BULLISH'), 2010);
    expect(res.regime).toBe('Bullish trend');
    expect(res.confidenceScore).toBeGreaterThanOrEqual(55);
    expect(res.disclaimer).toContain('not a guaranteed probability');
  });

  test('detects conflicting timeframes/indicators as Uncertain or mixed conditions', () => {
    const res = detectMarketRegime('XAUUSD', '15m', mockIndicators({ adx14: 28 }), mockStructure('BEARISH'), 2010);
    expect(res.regime).toBe('Uncertain or mixed conditions');
    expect(res.conflictingEvidence.length).toBeGreaterThan(0);
  });

  test('computes transparent 0-100 confluence score without claiming win probability', () => {
    const ind = mockIndicators();
    const str = mockStructure('BULLISH');
    const score = computeConfluenceScore(
      'XAUUSD',
      '15m',
      [
        {
          timeframe: '15m',
          indicators: ind,
          structure: str,
          liquidity: { instrument: 'XAUUSD', timeframe: '15m', tolerancePrice: 0.1, levels: [], sweeps: [], evaluatedAt: Date.now() },
          zones: { instrument: 'XAUUSD', timeframe: '15m', orderBlocks: [], fvgs: [], premiumDiscount: null, evaluatedAt: Date.now() }
        }
      ],
      []
    );
    expect(score.totalScore).toBeGreaterThan(0);
    expect(score.totalScore).toBeLessThanOrEqual(100);
    expect(score.disclaimer).toContain('NOT a probability');
  });

  test('validates copilot responses and blocks forbidden hallucinated/guarantee claims', () => {
    expect(validateCopilotResponse('XAUUSD is in a Bullish trend.').valid).toBe(true);
    expect(validateCopilotResponse('This setup has guaranteed profit!').valid).toBe(false);
    expect(validateCopilotResponse('100% win rate').valid).toBe(false);
  });

  test('enforces rate limits per client key', () => {
    const key = `test-client-${Date.now()}`;
    for (let i = 0; i < 30; i++) {
      expect(checkRateLimit(key)).toBe(true);
    }
    expect(checkRateLimit(key)).toBe(false);
  });
});

import { ICandle, getCandlesWithLiveFallback } from '../market/market.service';
import { validateNumbersGroundedInFacts } from '../ai/providers/ai-response-validator';
import { buildMarketOutlook, findHistoricalAnalogs, wilsonInterval } from './scenario-engine.service';
import { explainCandleAtIndex, explainCandles } from './candle-reason.service';
import { evaluateThesisOutcomeFromBars, evaluateTradeThesis } from './trade-thesis.service';
import { runHistoricalAdvisorReplay } from './validation-replay.service';

function makeCandles(count: number, basePrice = 100, startTs = 1_700_000_000_000, stepMs = 15 * 60_000): ICandle[] {
  const out: ICandle[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.35) * 0.8 + 0.12;
    const open = price;
    const close = Number((open + wave).toFixed(2));
    const high = Number((Math.max(open, close) + 0.45).toFixed(2));
    const low = Number((Math.min(open, close) - 0.45).toFixed(2));
    out.push({
      timestamp: startTs + i * stepMs,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 7) * 200,
    });
    price = close;
  }
  return out;
}

describe('Phases 2–6: AscentAI Trading Advisor', () => {
  it('enforces causality: appending future bars after asOf does not alter outlook', async () => {
    const base = makeCandles(90);
    const asOf = base[base.length - 1].timestamp + 15 * 60_000;

    const futureShock = makeCandles(20, base[base.length - 1].close + 50, asOf + 1);
    const withFuture = [...base, ...futureShock];

    const o1 = await buildMarketOutlook('NSE:RELIANCE', '15m', asOf, base);
    const o2 = await buildMarketOutlook('NSE:RELIANCE', '15m', asOf, withFuture);

    expect(o1.currentPrice).toBe(o2.currentPrice);
    expect(o1.atr14).toBe(o2.atr14);
    expect(o1.scenarios.map(s => s.invalidationPrice)).toEqual(o2.scenarios.map(s => s.invalidationPrice));
    expect(o1.analogs.n).toBe(o2.analogs.n);
  });

  it('never fabricates probabilities when n < 30 and computes valid Wilson CIs when n >= 30', () => {
    const shortCandles = makeCandles(25);
    const shortAnalogs = findHistoricalAnalogs(shortCandles, shortCandles[24].close, 1.0, null, shortCandles[24].timestamp + 1);
    expect(shortAnalogs.targetHitRate).toBeNull();
    expect(shortAnalogs.n).toBeLessThan(30);

    const ci = wilsonInterval(18, 30);
    expect(ci.low).toBeGreaterThan(0.4);
    expect(ci.high).toBeLessThan(0.8);
    expect(ci.low).toBeLessThanOrEqual(0.6);
    expect(ci.high).toBeGreaterThanOrEqual(0.6);
  });

  it('rejects ungrounded numbers in LLM text and accepts grounded numbers', () => {
    const facts = { entry: 2450.5, stop: 2430, target: 2495, netRR: 2.15 };
    const good = validateNumbersGroundedInFacts(
      'Entry near 2450.5 with stop at 2430 and target 2495 gives 2.15 R:R.',
      facts
    );
    expect(good.valid).toBe(true);

    const hallucinated = validateNumbersGroundedInFacts(
      'Entry near 2450.5 has an 87% win chance and target 2600.',
      facts
    );
    expect(hallucinated.valid).toBe(false);
    expect(hallucinated.ungroundedNumbers).toContain('87');
    expect(hallucinated.ungroundedNumbers).toContain('2600');
  });

  it('labels forming candle PROVISIONAL and closed candles immutable', async () => {
    const candles = makeCandles(40);
    const lastTs = candles[candles.length - 1].timestamp;

    // asOf is 2 minutes into the 15m bar -> forming bar is provisional
    const provRes = await explainCandles('NSE:RELIANCE', '15m', {
      limit: 5,
      asOf: lastTs + 2 * 60_000,
      customCandles: candles,
    });
    expect(provRes.reasons.length).toBe(5);
    expect(provRes.reasons[4].isProvisional).toBe(true);
    expect(provRes.reasons[4].summaryText).toContain('PROVISIONAL');
    expect(provRes.reasons[3].isProvisional).toBe(false);

    const single = explainCandleAtIndex(candles, 35, 'NSE:RELIANCE', '15m', { isProvisional: false });
    expect(single.ruleIds.length).toBeGreaterThan(0);
    expect(single.suggests.length).toBeGreaterThan(10);
  });

  it('evaluates Check My Trade thesis with 3 devil-advocate reasons, disclaimer, and outcome maturation', async () => {
    const candles = makeCandles(80);
    const last = candles[candles.length - 1];
    const asOf = last.timestamp + 15 * 60_000 + 1;

    const badThesis = await evaluateTradeThesis(
      {
        symbol: 'NSE:RELIANCE',
        timeframe: '15m',
        side: 'LONG',
        entry: last.close,
        stop: last.close + 2, // wrong side stop!
        targets: [last.close + 1],
        setupTag: 'CUSTOM',
        userReason: 'Testing invalid stop',
      },
      { asOf, customCandles: candles }
    );

    expect(badThesis.verdict).toBe('CONFLICT');
    expect(badThesis.devilsAdvocate.length).toBe(3);
    expect(badThesis.disclaimer).toBe('The decision is yours.');

    const outcome = evaluateThesisOutcomeFromBars(
      {
        side: 'LONG',
        entryPrice: 100,
        stopLoss: 98,
        targets: [104],
        createdAt: 1000,
      },
      [
        { timestamp: 2000, open: 100, high: 101, low: 99, close: 100.5, volume: 100 },
        { timestamp: 3000, open: 100.5, high: 104.5, low: 100, close: 104, volume: 100 },
      ]
    );
    expect(outcome.status).toBe('TARGET_HIT');
    expect(outcome.outcomeR).toBe(2);
  });

  it('runs causal historical replay validation against naive baselines', async () => {
    const candles = makeCandles(110);
    const rep = await runHistoricalAdvisorReplay('NSE:RELIANCE', '15m', {
      stepBars: 8,
      horizonBars: 10,
      customCandles: candles,
    });
    expect(rep.evaluatedBars).toBeGreaterThan(0);
    expect(rep.honestSummary.length).toBeGreaterThan(10);
    expect(rep.naiveRandomRate).toBe(0.5);
  });

  it('refuses synthetic candles in outlook, candle reasons, thesis, and replay', async () => {
    const feed = await getCandlesWithLiveFallback('NSE:RELIANCE', '15m', 60);
    expect(feed.dataSource).toBe('SYNTHETIC');
    expect(typeof feed.asOf).toBe('number');

    const outlook = await buildMarketOutlook('NSE:RELIANCE', '15m');
    expect(outlook.dataSource).toBe('SYNTHETIC');
    expect(outlook.scenarios).toEqual([]);
    expect(outlook.insufficientDataReason).toContain('synthetic');

    const reasons = await explainCandles('NSE:RELIANCE', '15m');
    expect(reasons.dataSource).toBe('SYNTHETIC');
    expect(reasons.reasons).toEqual([]);

    const thesis = await evaluateTradeThesis({
      symbol: 'NSE:RELIANCE',
      timeframe: '15m',
      side: 'LONG',
      entry: 2500,
      stop: 2480,
      targets: [2540],
      setupTag: 'CUSTOM',
      userReason: 'Test synthetic rejection',
    });
    expect(thesis.verdict).toBe('INSUFFICIENT_DATA');

    const replay = await runHistoricalAdvisorReplay('NSE:RELIANCE', '15m');
    expect(replay.evaluatedBars).toBe(0);
    expect(replay.honestSummary).toContain('INSUFFICIENT_DATA');
  });
});

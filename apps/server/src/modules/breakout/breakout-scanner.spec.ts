import request from 'supertest';
import { createApp } from '../../app';
import { getInstrumentsForAssetClass } from '../orderflow/orderflow-scanner.service';
import { evaluateBreakoutStrategy } from './breakout-strategies';
import { BREAKOUT_STRATEGIES, runBreakoutScan } from './breakout-scanner.service';

describe('Breakout Intelligence Engine & Strategy Validation', () => {
  const { app, close } = createApp();

  afterAll(() => close());

  test('Indian Stocks universe excludes forex and bonds and supports instrumentType filter', () => {
    const stocks = getInstrumentsForAssetClass('indian', 'stock');
    expect(stocks.length).toBeGreaterThan(0);
    expect(stocks.every(s => s.assetType === 'stock')).toBe(true);
    expect(stocks.some(s => s.assetType === 'forex' || s.assetType === 'bond')).toBe(false);
  });

  test('All 12 strategies evaluate deterministic candle fixtures independently', () => {
    const candles = Array.from({ length: 30 }, (_, i) => ({
      timestamp: 1_700_000_000_000 + i * 300_000,
      open: 100 + i * 0.2,
      high: 101 + i * 0.2,
      low: 99.5 + i * 0.2,
      close: 100.8 + i * 0.2,
      volume: i === 29 ? 3000 : 1000
    }));
    const inst: any = {
      symbol: 'NSE:RELIANCE',
      lastPrice: 106.8,
      sessionChangePct: 2.5,
      vwap: 103.5,
      strengthScore: 72,
      side: 'BULL',
      topOrderBlock: null,
      dataQuality: { isEstimatedOrderFlow: true },
      supportingConditions: ['Price > VWAP'],
      conflictingConditions: []
    };

    for (const s of BREAKOUT_STRATEGIES) {
      const res = evaluateBreakoutStrategy(s.id, candles, inst, 2.5);
      expect(res.conditions.length).toBeGreaterThan(0);
      expect(res.stopMethod.length).toBeGreaterThan(0);
      expect(res.targetMethod.length).toBeGreaterThan(0);
    }

    // RVOL = null when volume unavailable
    const noVol = evaluateBreakoutStrategy('ORB_15M', candles, inst, null);
    expect(noVol.conditions.some(c => c.status === 'UNAVAILABLE')).toBe(true);
  });

  test('runBreakoutScan separates Indian equities and returns strategy-specific setups', async () => {
    const res = await runBreakoutScan({
      assetClass: 'indian',
      instrumentType: 'stock',
      timeframe: '5m',
      strategy: 'BULL_BEAR_FLAG',
      direction: 'ALL',
      minScore: 0
    });

    expect(res.ok).toBe(true);
    expect(res.setups.length).toBeGreaterThan(0);
    expect(res.setups.every(s => s.strategyId === 'BULL_BEAR_FLAG')).toBe(true);
    expect(res.setups.every(s => s.instrumentType === 'stock')).toBe(true);
  });

  test('GET /api/v1/breakouts/health, /strategies, /scanner, and POST /simulate work end-to-end', async () => {
    const health = await request(app).get('/api/v1/breakouts/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);

    const strats = await request(app).get('/api/v1/breakouts/strategies');
    expect(strats.status).toBe(200);
    expect(strats.body.strategies.length).toBe(12);

    const scan = await request(app).get('/api/v1/breakouts/scanner?assetClass=crypto&timeframe=15m');
    expect(scan.status).toBe(200);
    expect(scan.body.ok).toBe(true);

    const setupId = scan.body.setups[0].id;
    const sim = await request(app).post(`/api/v1/breakouts/setups/${encodeURIComponent(setupId)}/simulate`).send({
      simulations: 500,
      seed: 42
    });
    if (sim.status === 200) {
      expect(sim.body.ok).toBe(true);
    } else {
      expect(sim.status).toBe(503);
      expect(sim.body.code).toBe('SIMULATION_SERVICE_UNAVAILABLE');
    }
  }, 15000);
});

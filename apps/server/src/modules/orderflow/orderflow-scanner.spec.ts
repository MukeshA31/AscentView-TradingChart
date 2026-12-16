import request from 'supertest';
import { createApp } from '../../app';
import { buildOrderFlowSnapshot, getInstrumentsForAssetClass } from './orderflow-scanner.service';

describe('Order Flow & Market Scanner Terminal', () => {
  const { app, close } = createApp();

  afterAll(() => close());

  test('loads dynamic Indian, Crypto, and Forex universes from INSTRUMENT_CATALOG', () => {
    const indian = getInstrumentsForAssetClass('indian');
    const crypto = getInstrumentsForAssetClass('crypto');
    const forex = getInstrumentsForAssetClass('forex');

    expect(indian.length).toBeGreaterThan(0);
    expect(crypto.length).toBeGreaterThan(0);
    expect(forex.length).toBeGreaterThan(0);
  });

  test('buildOrderFlowSnapshot computes breadth, sectors, and setups for Indian Stocks 5m', async () => {
    const snap = await buildOrderFlowSnapshot({
      assetClass: 'indian',
      timeframe: '5m',
      sortMode: 'MAX_GAINS',
      topN: 3
    });

    expect(snap.ok).toBe(true);
    expect(snap.assetClass).toBe('indian');
    expect(snap.timeframe).toBe('5m');
    expect(snap.breadth.total).toBe(snap.instruments.length);
    expect(snap.sectors.length).toBeGreaterThan(0);
    expect(snap.topBullish.length).toBeLessThanOrEqual(3);
    expect(snap.topBearish.length).toBeLessThanOrEqual(3);
    expect(snap.instruments[0].dataQuality.depthAvailable).toBe(false);
    expect(snap.instruments[0].dataQuality.missingMetrics.length).toBeGreaterThan(0);
  });

  test('Forex snapshot explicitly marks FX order-flow metrics as unavailable/N/A', async () => {
    const snap = await buildOrderFlowSnapshot({
      assetClass: 'forex',
      timeframe: '15m',
      sortMode: 'SETUP_SCORE',
      topN: 3
    });

    expect(snap.ok).toBe(true);
    expect(snap.instruments.length).toBeGreaterThan(0);
    expect(snap.instruments[0].buyPct).toBeNull();
    expect(snap.instruments[0].cvd).toBeNull();
    expect(snap.instruments[0].dataQuality.missingMetrics).toContain('Global FX Order Book');
  });

  test('GET /api/v1/orderflow/universes & /snapshot & /provider-status return 200', async () => {
    const uni = await request(app).get('/api/v1/orderflow/universes');
    expect(uni.status).toBe(200);
    expect(uni.body.ok).toBe(true);
    expect(uni.body.universes.length).toBe(3);

    const status = await request(app).get('/api/v1/orderflow/provider-status');
    expect(status.status).toBe(200);
    expect(status.body.ok).toBe(true);

    const snap = await request(app).get('/api/v1/orderflow/snapshot?assetClass=crypto&timeframe=5m&sortMode=FLOW_SCORE');
    expect(snap.status).toBe(200);
    expect(snap.body.ok).toBe(true);
    expect(snap.body.assetClass).toBe('crypto');
  });
});

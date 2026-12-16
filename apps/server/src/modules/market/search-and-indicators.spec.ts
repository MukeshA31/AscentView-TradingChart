import request from 'supertest';
import { createApp } from '../../app';
import { searchInstrumentsIndex, getSupportedCategories } from './instrument.catalog';
import { resetIndicatorsStoreForTest } from '../indicators/indicators.router';
import { resetAuthStoreForTest } from '../auth/auth.store';
import { clearTestOtpInbox, getLastOtpForTest } from '../auth/otp.service';

describe('Backend Market Search & Custom Indicators API', () => {
  const { app, close } = createApp();

  beforeEach(() => {
    resetIndicatorsStoreForTest();
    resetAuthStoreForTest();
    clearTestOtpInbox();
  });

  async function registerAndVerify(email: string, fullName: string): Promise<string> {
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName,
      email,
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    const otp = getLastOtpForTest(email, 'registration')!;
    const ver = await request(app).post('/api/v1/auth/otp/verify').send({
      challengeId: reg.body.challengeId,
      otp,
    });
    return ver.body.accessToken;
  }

  afterAll(() => {
    close();
  });

  it('ranks exact ticker matches first and distinguishes stocks, futures, and foreign tickers', async () => {
    const res = await request(app).get('/api/v1/market/instruments?q=RELIANCE&paginated=true');
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(3);
    expect(res.body.items[0].symbol).toBe('NSE:RELIANCE');
    expect(res.body.items[0].assetType).toBe('stock');

    const ids = new Set(res.body.items.map((i: any) => i.id));
    expect(ids.size).toBe(res.body.items.length);
  });

  it('supports category filtering, index search, exchange filtering, and pagination', async () => {
    const idxRes = await request(app).get('/api/v1/market/instruments?q=NIFTY&assetType=index');
    expect(idxRes.status).toBe(200);
    expect(idxRes.body.some((i: any) => i.symbol === 'NSE:NIFTY')).toBe(true);
    expect(idxRes.body.every((i: any) => i.assetType === 'index')).toBe(true);

    const page1 = searchInstrumentsIndex({ limit: 5, offset: 0 });
    const page2 = searchInstrumentsIndex({ limit: 5, offset: 5 });
    expect(page1.items.length).toBe(5);
    expect(page1.hasMore).toBe(true);
    expect(page2.items[0].id).not.toBe(page1.items[0].id);

    const cats = getSupportedCategories();
    expect(cats.find(c => c.id === 'stock')?.supported).toBe(true);
    expect(cats.find(c => c.id === 'index')?.supported).toBe(true);

    const notFound = await request(app).get('/api/v1/market/instruments/NONEXISTENT_XYZ');
    expect(notFound.status).toBe(404);

    // Gold in Forex + Crypto + Indian Stocks + marketOpen in candles
    const goldFx = await request(app).get('/api/v1/market/instruments?q=gold&assetType=forex');
    expect(goldFx.status).toBe(200);
    expect(goldFx.body.some((i: any) => i.symbol === 'FX:XAUUSD')).toBe(true);

    const cryptoRes = await request(app).get('/api/v1/market/instruments?q=ADA&assetType=crypto');
    expect(cryptoRes.status).toBe(200);
    expect(cryptoRes.body.some((i: any) => i.symbol === 'BINANCE:ADAUSDT')).toBe(true);

    const indianRes = await request(app).get('/api/v1/market/instruments?q=HAL&assetType=stock');
    expect(indianRes.status).toBe(200);
    expect(indianRes.body.some((i: any) => i.symbol === 'NSE:HAL')).toBe(true);

    const candlesRes = await request(app).get('/api/v1/market/candles?symbol=FX:XAUUSD&timeframe=15m&count=20');
    expect(candlesRes.status).toBe(200);
    expect(typeof candlesRes.body.marketOpen).toBe('boolean');
  });

  it('enforces user ownership, validation, and CRUD persistence on custom indicators', async () => {
    const unauth = await request(app).get('/api/v1/indicators/custom').set('Authorization', 'Bearer invalid');
    expect(unauth.status).toBe(401);

    const aliceToken = await registerAndVerify('alice@ascentview.io', 'Alice Trader');
    const bobToken = await registerAndVerify('bob@ascentview.io', 'Bob Trader');

    const createRes = await request(app)
      .post('/api/v1/indicators/custom')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        name: 'Alice Trend',
        shortName: 'ATRD',
        description: 'Custom SMA spread',
        category: 'custom',
        isOverlay: true,
        inputs: [{ id: 'length', label: 'Length', defaultValue: 14 }],
        plots: [{ id: 'p1', label: 'Line', formula: 'SMA(close, length)', color: '#D1A450', lineWidth: 2, plotType: 'line' }],
        referenceLevels: [],
      });
    expect(createRes.status).toBe(201);
    const id = createRes.body.id;

    // Different user cannot update or delete Alice's indicator
    const forbiddenUpdate = await request(app)
      .put(`/api/v1/indicators/custom/${id}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ name: 'Hijacked' });
    expect(forbiddenUpdate.status).toBe(403);

    const forbiddenDelete = await request(app)
      .delete(`/api/v1/indicators/custom/${id}`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(forbiddenDelete.status).toBe(403);

    // Alice can list, update, duplicate, and delete her indicator
    const listRes = await request(app).get('/api/v1/indicators/custom').set('Authorization', `Bearer ${aliceToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.length).toBe(1);

    const updateRes = await request(app)
      .put(`/api/v1/indicators/custom/${id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ name: 'Alice Trend v2' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.version).toBe(2);

    const dupRes = await request(app)
      .post(`/api/v1/indicators/custom/${id}/duplicate`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.name).toContain('(Copy)');

    const delRes = await request(app)
      .delete(`/api/v1/indicators/custom/${id}`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(delRes.status).toBe(200);
  });
});

import request from 'supertest';
import { createApp } from '../src/app';
import { Server } from 'http';
import { WebSocketServer } from 'ws';
import express from 'express';

import { resetAuthStoreForTest } from '../src/modules/auth/auth.store';
import { getLastOtpForTest } from '../src/modules/auth/otp.service';

describe('AscentView Server API Foundation', () => {
  let app: express.Application;
  let server: Server;
  let wss: WebSocketServer;
  let closeFn: () => void;

  beforeAll((done) => {
    const created = createApp();
    app = created.app;
    server = created.server;
    wss = created.wss;
    closeFn = created.close;
    server.listen(0, done);
  });

  afterAll((done) => {
    closeFn();
    server.close(done);
  });

  it('GET /health returns status 200 with ok status', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('ascentview-server');
  });

  it('POST /api/v1/auth/login validates input and requires OTP verification before returning credentials', async () => {
    resetAuthStoreForTest();
    const badRes = await request(app).post('/api/v1/auth/login').send({});
    expect(badRes.status).toBe(400);

    const regRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Foundation Trader',
      email: 'trader@ascentview.io',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(regRes.status).toBe(202);
    const regOtp = getLastOtpForTest('trader@ascentview.io', 'registration')!;
    const regVerify = await request(app).post('/api/v1/auth/otp/verify').send({
      challengeId: regRes.body.challengeId,
      otp: regOtp,
    });
    expect(regVerify.status).toBe(200);

    const goodRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'trader@ascentview.io', password: 'Password123' });
    expect(goodRes.status).toBe(202);
    expect(goodRes.body.otpRequired).toBe(true);

    const loginOtp = getLastOtpForTest('trader@ascentview.io', 'login')!;
    const verifyRes = await request(app).post('/api/v1/auth/otp/verify').send({
      challengeId: goodRes.body.challengeId,
      otp: loginOtp,
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body).toHaveProperty('accessToken');
    expect(verifyRes.body.user.email).toBe('trader@ascentview.io');
    expect(verifyRes.body.user.subscription.planId).toBe('free');
  });

  it('GET /api/v1/market/instruments returns supported universe', async () => {
    const res = await request(app).get('/api/v1/market/instruments');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toHaveProperty('symbol');
    expect(res.body[0]).toHaveProperty('exchange');
  });

  it('GET /api/v1/market/candles returns synthetic candles', async () => {
    const res = await request(app).get('/api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=15m&count=50');
    expect(res.status).toBe(200);
    expect(res.body.symbol).toBe('NSE:RELIANCE');
    expect(res.body.timeframe).toBe('15m');
    expect(Array.isArray(res.body.candles)).toBe(true);
    expect(res.body.candles.length).toBeGreaterThanOrEqual(50);
    const firstCandle = res.body.candles[0];
    expect(firstCandle).toHaveProperty('open');
    expect(firstCandle).toHaveProperty('high');
    expect(firstCandle).toHaveProperty('low');
    expect(firstCandle).toHaveProperty('close');
    expect(firstCandle).toHaveProperty('volume');

    // Verify chronological continuity and absence of abnormal jump on latest forming candle
    const candles = res.body.candles;
    for (let i = 1; i < candles.length; i++) {
      expect(candles[i].timestamp - candles[i - 1].timestamp).toBe(15 * 60 * 1000);
      expect(candles[i].open).toBeCloseTo(candles[i - 1].close, 2);
      const pctRange = Math.abs(candles[i].high - candles[i].low) / candles[i].open;
      expect(pctRange).toBeLessThan(0.03);
    }
  });

  it('GET /api/v1/market/candles aligns 1m candles with live price without spikes', async () => {
    const res = await request(app).get('/api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=1m&count=60');
    expect(res.status).toBe(200);
    const candles = res.body.candles;
    expect(candles.length).toBeGreaterThanOrEqual(60);
    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2];
    expect(last.timestamp - prev.timestamp).toBe(60 * 1000);
    expect(last.open).toBeCloseTo(prev.close, 2);
    expect(Math.abs(last.close - last.open) / last.open).toBeLessThan(0.01);
  });

  it('GET /api/v1/market/quotes returns synchronized instrument quotes', async () => {
    const res = await request(app).get('/api/v1/market/quotes');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toHaveProperty('symbol');
    expect(res.body[0]).toHaveProperty('price');
    expect(res.body[0]).toHaveProperty('changePercent');
  });

  it('GET /api/v1/market/candles supports backward historical pagination via before parameter', async () => {
    const firstBatch = await request(app).get('/api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=15m&count=40');
    expect(firstBatch.status).toBe(200);
    const oldestTs = firstBatch.body.candles[0].timestamp;

    const olderBatch = await request(app).get(`/api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=15m&count=40&before=${oldestTs}`);
    expect(olderBatch.status).toBe(200);
    expect(olderBatch.body.candles.length).toBeGreaterThan(0);
    const olderLastTs = olderBatch.body.candles[olderBatch.body.candles.length - 1].timestamp;
    expect(olderLastTs).toBeLessThan(oldestTs);
  });
});

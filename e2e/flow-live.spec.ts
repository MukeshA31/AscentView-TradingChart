import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';

// Explicit opt-in. The real order-flow API runs in-process with a test-only user.
// No local broker, production credentials or externally listening server required.
test('live Binance Spot to authenticated API and Angular canvas', async ({ page }) => {
  test.skip(process.env.VERIFY_LIVE_SPOT !== '1', 'Opt in to public network access');
  Object.assign(process.env, {
    NODE_ENV: 'test',
    PERSISTENCE_MODE: 'memory',
    REDIS_ENABLED: 'false',
    ORDER_FLOW_DISTRIBUTION_ENABLED: 'true',
    SMTP_USER: '',
    SMTP_PASS: '',
  });
  const { createApp } = require('../apps/server/dist/app');
  const { getLastOtpForTest } = require('../apps/server/dist/modules/auth/otp.service');
  const { sharedStore } = require('../apps/server/dist/modules/orderflow/trade-store');
  const request = require('../apps/server/node_modules/supertest');
  const { app, close } = createApp();
  const api = request(app);
  const symbol = 'BINANCE:BTCUSDT';
  try {
    const email = 'flow@example.test';
    const reg = await api
      .post('/api/v1/auth/register')
      .send({ email, fullName: 'Flow Test', password: 'Password123', confirmPassword: 'Password123' })
      .expect(202);
    const auth = await api
      .post('/api/v1/auth/otp/verify')
      .send({
        challengeId: reg.body.challengeId,
        otp: getLastOtpForTest(email, 'registration'),
      })
      .expect(200);
    await page.addInitScript((symbol) => {
      const pane = {
        id: 'pane-0',
        symbol,
        timeframe: '1m',
        chartType: 'footprint-bid',
        activeIndicators: [],
        settings: {},
        drawings: [],
      };
      localStorage.setItem(
        'ascentview_workspaces_v1',
        JSON.stringify([
          {
            id: 'live',
            name: 'Live',
            gridType: '1x1',
            syncSettings: {},
            panes: [pane],
            activePaneId: pane.id,
          },
        ]),
      );
    }, symbol);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()),
        p = url.pathname;
      if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
      if (p.startsWith('/api/v1/order-flow/')) {
        const r = await api
          .get(p + url.search)
          .set('Authorization', route.request().headers()['authorization'] || '');
        return route.fulfill({ status: r.status, json: r.body });
      }
      if (p.endsWith('/auth/refresh') || p.endsWith('/auth/me')) return route.fulfill({ json: auth.body });
      if (p.startsWith('/api/')) return route.fulfill({ json: { items: [], candles: [], results: [] } });
      if (/^\/[\w.-]+\.(js|css|woff2|ico|svg)$/.test(p) || p === '/chart')
        return route.fulfill({
          path: resolve('apps/web/dist/ascentview-web/browser', p === '/chart' ? 'index.html' : p.slice(1)),
        });
      return route.abort();
    });
    await page.goto('/chart');
    const panel = page.locator('app-footprint-controls');
    await expect(panel).toContainText('LIVE', { timeout: 30000 });
    await expect(page.locator('.ohlc-values')).toContainText('fills');
    await panel.getByText('Market detail', { exact: true }).click();
    await expect(page.locator('app-flow-details tbody tr').first()).toContainText(/BUY|SELL/);
    await page.getByLabel('Market detail', { exact: true }).selectOption('volume-profile');
    await expect(page.locator('app-flow-details')).toContainText('VAH', { timeout: 10000 });
    const feed = sharedStore(symbol).feed;
    const initial = feed.liveEvents;
    await expect.poll(() => feed.liveEvents, { timeout: 12000 }).toBeGreaterThan(initial);
    expect(feed.gap()).toBeUndefined();
  } finally {
    sharedStore(symbol).feed.stop();
    close();
  }
});

import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';

test('footprint workspace uses only executed series and saves controls (fixture)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const user = {
    id: 'fixture',
    firstName: 'Flow',
    lastName: 'Test',
    role: 'user',
    subscription: { planId: 'free' },
  };
  let updates = 0;
  const start = Date.UTC(2026, 1, 1);
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    const labels: string[] = [];
    (window as any).flowLabels = labels;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
      if (this.canvas.classList.contains('series-layer')) labels.push(text);
      draw.call(this, text, x, y, maxWidth);
    };
    if (localStorage.getItem('ascentview_workspaces_v1')) return;
    const pane = {
      id: 'pane-0',
      symbol: 'BINANCE:BTCUSDT',
      timeframe: '1m',
      chartType: 'candles',
      activeIndicators: [],
      settings: {},
      drawings: [],
    };
    localStorage.setItem(
      'ascentview_workspaces_v1',
      JSON.stringify([
        {
          id: 'fixture',
          name: 'Flow',
          gridType: '1x1',
          syncSettings: {},
          panes: [pane],
          activePaneId: pane.id,
        },
      ]),
    );
  });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()),
      p = url.pathname;
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) return route.abort();
    if (p.startsWith('/api/')) {
      if (p.endsWith('/refresh') || p.endsWith('/me'))
        return route.fulfill({ json: { user, accessToken: 'fixture' } });
      if (p.endsWith('/capabilities'))
        return route.fulfill({
          json: { footprint: url.searchParams.get('symbol') === 'BINANCE:BTCUSDT', enabled: true },
        });
      if (p.endsWith('/footprint') || p.endsWith('/replay')) {
        updates++;
        const levels = [100, 101, 102].map((price, i) => ({
          price: String(price),
          isPoc: i === 2,
          sellVolume: '1',
          buyVolume: String(i + 1),
          delta: String(i),
          totalVolume: String(i + 2),
          unknownVolume: '0',
          tradeCount: 2,
          deltaPercent: (100 * i) / (i + 2),
        }));
        const bars = [0, 1, 2].map((i) => ({
          openTime: start + i * 60000,
          open: '100',
          low: '100',
          high: '102',
          close: '102',
          levels,
          coverage: i === 2 ? 'DEVELOPING' : 'CLOSED',
          bucketSize: '1',
          delta: '3',
          deltaPercent: 33.3333,
          totalVolume: '9',
          cumulativeDelta: String(3 * (i + 1)),
        }));
        if (p.endsWith('/replay')) {
          const cutoff = Number(url.searchParams.get('at'));
          return route.fulfill({ json: { bars: bars.filter(b=>b.openTime+60000<=cutoff),first:start,status:'HISTORICAL' } });
        }
        return route.fulfill({ json: { bars, first: start, status: 'LIVE', persistence: 'FIXTURE' } });
      }
      return route.fulfill({ json: { candles: [], items: [], results: [], symbols: [] } });
    }
    if (/^\/[\w.-]+\.(js|css|woff2|ico|svg)$/.test(p) || ['/', '/chart'].includes(p))
      return route.fulfill({
        path: resolve('apps/web/dist/ascentview-web/browser', p.includes('.') ? p.slice(1) : 'index.html'),
      });
    return route.abort();
  });
  await page.goto('/chart');
  const selector = page.getByLabel('Footprint chart');
  for (const mode of ['bid', 'delta', 'volume']) {
    await page.evaluate(() => {
      (window as any).flowLabels.length = 0;
    });
    await selector.selectOption('footprint-' + mode);
    await expect(page.locator('app-footprint-controls')).toContainText('FIXTURE');
    await expect(page.locator('canvas.series-layer')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as any).flowLabels))
      .toContain(mode === 'bid' ? '1 × 2' : mode === 'delta' ? '+1' : '4');
  }
  const box = await page.locator('canvas.overlay-layer').boundingBox();
  if (!box) throw Error('missing overlay');
  await page.mouse.move(box.x + box.width - 180, box.y + box.height * 0.45);
  await expect(page.locator('app-footprint-controls .hint')).toContainText('fills');
  await page.mouse.wheel(0, -120);
  await page.getByText('Footprint settings', { exact: true }).first().click();
  await page.getByLabel('Ticks per level').fill('5');
  await page.getByLabel('Imbalances · closed bars').check();
  await page.getByLabel('Volume Delta').uncheck();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('app-footprint-controls')).toContainText('5 ticks');
  const previous = updates;
  await expect.poll(() => updates).toBeGreaterThan(previous);
  await page.reload();
  await expect(page.locator('app-footprint-controls')).toContainText('5 ticks');
  await expect(selector).toHaveValue('footprint-volume');
  await page.getByText('Footprint settings', { exact: true }).first().click();
  await expect(page.getByLabel('Imbalances · closed bars')).toBeChecked();
  await expect(page.getByLabel('Volume Delta')).not.toBeChecked();
  await page.getByLabel('Replay cutoff').fill(await page.evaluate((ms)=>{
    const d=new Date(ms);
    return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,19);
  },start+60000));
  await page.getByRole('button',{name:'Apply'}).click();
  await expect(page.locator('app-footprint-controls')).toContainText('Replay 2026-02-01');
  await expect(page.locator('.ohlc-values')).toContainText('CVD 3');
  await page.getByLabel('Previous second').click();
  await expect(page.locator('.ohlc-values')).toHaveCount(0);
  await page.getByLabel('Next second').click();
  await expect(page.locator('.ohlc-values')).toContainText('CVD 3');
  await page.locator('app-footprint-controls').getByText('Exit',{exact:true}).click();
  await expect(page.locator('.ohlc-values')).toContainText('CVD 9');
  await page.getByLabel('Chart interval',{exact:true}).click();
  await page.locator('.tf-opt').getByText('5m',{exact:true}).or(page.locator('button.tf-opt').filter({hasText:/^5m$/})).first().click({timeout:5000});
  await expect(page.getByLabel('Chart interval',{exact:true})).toContainText('5m');
  for(const label of ['Volume Delta (Footprint)','Cumulative Volume Delta (Footprint)']){
    await page.locator('app-top-header button[title^="Indicators"]').click();
    await page.getByPlaceholder(/^Search indicators/).fill(label);
    await page.locator('.indicator-row').getByText(label,{exact:true}).click({timeout:5000});
  }
  await expect(page.locator('.subpane-header-row')).toHaveCount(2);
  await page.evaluate(() => {
    const key = 'ascentview_workspaces_v1';
    const layouts = JSON.parse(localStorage.getItem(key)!);
    layouts[0].panes[0].symbol = 'FX:XAUUSD';
    localStorage.setItem(key, JSON.stringify(layouts));
  });
  await page.reload();
  await expect(page.locator('app-footprint-controls')).toContainText('unavailable for FX:XAUUSD');
  expect(errors).toEqual([]);
});

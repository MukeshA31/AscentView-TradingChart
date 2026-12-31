import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';

test('dev redirects AI and ML links and leaves chart controls available', async ({ page }) => {
  const calls: string[] = [];
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/')) {
      calls.push(path);
      return route.fulfill({ json: path === '/api/v1/features' ? { aiEnabled: false } :
        { items: [], symbols: [], candles: [], results: [] } });
    }
    if (/^\/[\w.-]+\.(js|css|woff2|ico|svg)$/.test(path) || ['/chart', '/ai-agent', '/overview/ml'].includes(path)) {
      return route.fulfill({
        path: resolve('apps/web/dist/ascentview-web/browser', path.includes('.') ? path.slice(1) : 'index.html')
      });
    }
    return route.abort();
  });
  for (const path of ['/ai-agent', '/overview/ml']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/chart$/);
    await expect(page.getByLabel('Footprint chart')).toBeVisible();
    await expect(page.getByTitle('AscentView AI Assistant')).toHaveCount(0);
    await expect(page.getByText(/^(AI Lens|ML Lab)$/)).toHaveCount(0);
  }
  expect(calls).toContain('/api/v1/features');
  expect(calls.filter(path => /\/(ascent-ai|ai|ml)(\/|$)/.test(path))).toEqual([]);
});

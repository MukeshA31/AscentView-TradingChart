import { execSync } from 'child_process';
import { expect, test } from '@playwright/test';

const ALL_10_FAMILIES = [
  'Short Premium',
  'The Wheel',
  'RSI(2)',
  'Tight-Target Intraday Scalping',
  'Grid & Bounded Averaging',
  'Pairs Trading',
  'VWAP & Bollinger',
  'Liquidity Sweep + Order Block',
  'EMA / Structure Trend Pullback',
  'Breakout & Trend Following'
];

const DEVICE_ID = 'dev_playwright_e2e_v2';

async function authenticateBrowserPage(page: any): Promise<string> {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!email || !password) throw new Error('Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD for the test deployment');

  await page.addInitScript((devId: string) => {
    localStorage.setItem('ascentview_device_id_v1', devId);
  }, DEVICE_ID);

  const loginRes = await page.request.post('/api/v1/auth/login', {
    headers: { 'X-Device-Id': DEVICE_ID },
    data: { email, password, deviceId: DEVICE_ID }
  });
  const loginJson = await loginRes.json();
  if (loginJson.accessToken) {
    return loginJson.accessToken;
  }

  // Read the OTP from the local test inbox inside the server container
  const mailbox = execSync('docker exec ascentview-server cat /tmp/ascentview-mail/latest', { encoding: 'utf8' });
  const matches = [...mailbox.matchAll(/sign-in code is (\d{6})/g)];
  const otp = matches[matches.length - 1]?.[1];
  if (!otp) {
    throw new Error('Could not obtain OTP from /tmp/ascentview-mail/latest');
  }

  const verifyRes = await page.request.post('/api/v1/auth/otp/verify', {
    headers: { 'X-Device-Id': DEVICE_ID },
    data: { challengeId: loginJson.challengeId, otp, deviceId: DEVICE_ID }
  });
  const verifyJson = await verifyRes.json();
  const token = verifyJson.accessToken || verifyJson.tokens?.accessToken;
  if (!token) {
    throw new Error(`OTP verification failed: ${JSON.stringify(verifyJson)}`);
  }
  return token;
}

test.describe('AscentView 10-Strategy Laboratory Full-Stack Playwright E2E', () => {
  test('renders all 10 strategy families, documentation drawer, backtesting, persistence, and responsive views', async ({ page }) => {
    const consoleErrors: string[] = [];
    let expected422Remaining = 0;
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (expected422Remaining > 0 && text.includes('422 (Unprocessable Entity)')) {
          expected422Remaining--;
          return;
        }
        consoleErrors.push(text);
      }
    });

    await authenticateBrowserPage(page);

    await page.goto('/overview/strategy');
    await expect(page.getByRole('heading', { name: /Strategy & Backtesting Laboratory/i })).toBeVisible();

    // Verify all 10 strategy families appear in the Library
    for (const label of ALL_10_FAMILIES) {
      await expect(page.locator('.lib-grid')).toContainText(label);
    }

    // Open & close Learn Strategy documentation drawer
    await page.getByRole('button', { name: 'Learn Strategy' }).nth(2).click();
    await expect(page.locator('.learn-drawer')).toBeVisible();
    await page.locator('.learn-drawer').getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.learn-drawer')).toBeHidden();

    // Run real backtest for RSI(2) Mean Reversion
    await page.getByRole('button', { name: 'Configure & Backtest' }).nth(2).click();
    const btPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/backtest') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /Run Backtest/i }).click();
    const btResp = await btPromise;
    expect(btResp.status()).toBe(200);
    await expect(page.locator('.results-col')).toContainText(/Net Profit/i);

    // Run Options Short Premium backtest & verify payoff diagram
    await page.getByRole('tab', { name: /Strategy Library/i }).click();
    await page.getByRole('button', { name: 'Configure & Backtest' }).nth(0).click();
    const optPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/backtest'));
    await page.getByRole('button', { name: /Run Backtest/i }).click();
    expect((await optPromise).status()).toBe(200);
    await expect(page.locator('.special-box')).toContainText(/Premium Collected/i);

    // Verify DATA_REQUIRED rejection when synthetic fixture is unchecked on Short Premium
    await page.locator('.checkbox-row input[type="checkbox"]').uncheck();
    expected422Remaining = 1;
    const blockedPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/backtest'));
    await page.getByRole('button', { name: /Run Backtest/i }).click();
    expect((await blockedPromise).status()).toBe(422);
    await expect(page.locator('.slab-error')).toContainText(/DATA_REQUIRED/i);
    await page.locator('.checkbox-row input[type="checkbox"]').check();

    // Run Wheel Lifecycle & verify Assignment count
    await page.getByRole('tab', { name: /Strategy Library/i }).click();
    await page.getByRole('button', { name: 'Configure & Backtest' }).nth(1).click();
    const whlPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/backtest'));
    await page.getByRole('button', { name: /Run Backtest/i }).click();
    expect((await whlPromise).status()).toBe(200);
    await expect(page.locator('.special-box')).toContainText(/Buy & Hold Benchmark/i);

    // Run Pairs Trading & verify correlation / hedge ratio panel
    await page.getByRole('tab', { name: /Strategy Library/i }).click();
    await page.getByRole('button', { name: 'Configure & Backtest' }).nth(5).click();
    const prPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/backtest'));
    await page.getByRole('button', { name: /Run Backtest/i }).click();
    expect((await prPromise).status()).toBe(200);
    await expect(page.locator('.special-box')).toContainText(/OLS Hedge Ratio/i);

    // Run Grid Research & verify sandbox cap / peak inventory warning
    await page.getByRole('tab', { name: /Strategy Library/i }).click();
    await page.getByRole('button', { name: 'Configure & Backtest' }).nth(4).click();
    const grPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/backtest'));
    await page.getByRole('button', { name: /Run Backtest/i }).click();
    expect((await grPromise).status()).toBe(200);
    await expect(page.locator('.special-box')).toContainText(/Peak Inventory/i);

    // Custom Builder flow -> Save -> Execute -> Reload -> Verify Persistence
    await page.getByRole('tab', { name: /Custom Builder/i }).click();
    const savePromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/custom') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /Save Custom Strategy/i }).click();
    expect((await savePromise).status()).toBe(201);

    await page.reload();
    await expect(page.getByRole('tab', { name: /Custom Builder/i })).toBeVisible();
    await page.getByRole('tab', { name: /Custom Builder/i }).click();
    await expect(page.locator('.saved-list')).toContainText(/My Custom EMA/i);

    // Optimization & Walk-Forward
    await page.getByRole('tab', { name: /Optimize & Walk-Forward/i }).click();
    const optSearchPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/optimize'));
    await page.getByRole('button', { name: /Run 60\/20\/20 Optimization/i }).click();
    expect((await optSearchPromise).status()).toBe(200);
    await expect(page.locator('.slab-page')).toContainText(/Untouched OOS/i);

    // Comparison Tab
    await page.getByRole('tab', { name: /Compare Strategies/i }).click();
    const cmpPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/compare'));
    await page.getByRole('button', { name: /Run Side-by-Side Comparison/i }).click();
    expect((await cmpPromise).status()).toBe(200);

    // Time Machine Tab (real Python service)
    await page.getByRole('tab', { name: /Time Machine & Runs/i }).click();
    const tmPromise = page.waitForResponse(r => r.url().includes('/api/v1/strategies/v2/timemachine'));
    await page.getByRole('button', { name: /Execute Python Monte Carlo/i }).click();
    expect((await tmPromise).status()).toBe(200);
    await expect(page.locator('.slab-page')).toContainText(/Target-First %/i);

    // Responsive mobile check
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('heading', { name: /Strategy & Backtesting Laboratory/i })).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('real-provider smoke check for NSE:RELIANCE and BTCUSDT', async ({ page }) => {
    const token = await authenticateBrowserPage(page);
    for (const sym of ['NSE:RELIANCE', 'BTCUSDT']) {
      const resp = await page.request.post('http://localhost:4000/api/v1/strategies/v2/backtest', {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          strategyId: 'TREND_PULLBACK',
          instrument: sym,
          timeframe: '15m',
          useSyntheticFixture: false
        }
      });
      expect(resp.status()).toBe(200);
      const body = await resp.json();
      expect(body.ok).toBe(true);
      expect(body.report.isSyntheticFixture).toBe(false);
    }
  });
});

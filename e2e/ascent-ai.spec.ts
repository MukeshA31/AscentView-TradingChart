import { execSync } from 'child_process';
import { expect, test } from '@playwright/test';

const DEVICE_ID = 'dev_playwright_ascent_ai';

async function authenticateUser(page: any, email?: string, password?: string): Promise<string> {
  const targetEmail = email || process.env.E2E_ADMIN_EMAIL;
  const targetPassword = password || process.env.E2E_ADMIN_PASSWORD;
  if (!targetEmail || !targetPassword) throw new Error('Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD for the test deployment');

  await page.addInitScript((devId: string) => {
    localStorage.setItem('ascentview_device_id_v1', devId);
  }, DEVICE_ID);

  const loginRes = await page.request.post('/api/v1/auth/login', {
    headers: { 'X-Device-Id': DEVICE_ID },
    data: { email: targetEmail, password: targetPassword, deviceId: DEVICE_ID }
  });
  const loginJson = await loginRes.json();
  if (loginJson.accessToken) return loginJson.accessToken;

  const mailbox = execSync('docker exec ascentview-server cat /tmp/ascentview-mail/latest', { encoding: 'utf8' });
  const matches = [...mailbox.matchAll(/sign-in code is (\d{6})/g)];
  const otp = matches[matches.length - 1]?.[1];
  if (!otp) throw new Error('Failed to extract OTP from the Docker-only inbox');

  const verifyRes = await page.request.post('/api/v1/auth/otp/verify', {
    headers: { 'X-Device-Id': DEVICE_ID },
    data: { challengeId: loginJson.challengeId, otp, deviceId: DEVICE_ID }
  });
  const verifyJson = await verifyRes.json();
  const token = verifyJson.accessToken || verifyJson.tokens?.accessToken;
  if (!token) throw new Error('OTP verify failed in Playwright setup');
  return token;
}

test.describe('AscentAI Full-Stack E2E (Live Ollama qwen3.5:4b, PG, Python ML)', () => {
  test('Scenarios A-G: Ollama connectivity, SSE streaming chat, analysis, scanner, learning lifecycle, safety & responsive UI', async ({ page }) => {
    test.setTimeout(180_000);
    const consoleErrors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const token = await authenticateUser(page);
    await page.goto('/ai-agent');

    // Scenario A: Ollama connection & model verification
    await expect(page.getByRole('heading', { name: /AscentAI Local Intelligence/i })).toBeVisible();
    await expect(page.locator('.ai-header')).toContainText(/Ollama Online.*qwen3\.5:4b/i);
    await expect(page.locator('.ai-header')).toContainText(/Live Money Locked/i);

    // Scenario B: AI Market Analysis grounded in real backend data & tools
    const analyzePromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/analyze') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /Analyze Setup/i }).click();
    const analyzeResp = await analyzePromise;
    expect(analyzeResp.status()).toBe(200);
    const analyzeJson = await analyzeResp.json();
    expect(analyzeJson.decision.instrument).toBe('NSE:RELIANCE');
    expect(['WATCH', 'WAIT_FOR_CONFIRMATION', 'PAPER_LONG_CANDIDATE', 'PAPER_SHORT_CANDIDATE', 'NO_TRADE']).toContain(analyzeJson.decision.action);
    await expect(page.locator('.decision-box')).toBeVisible();

    // Scenario A & B (Copilot SSE streaming + tool trace + reload persistence using REAL local Ollama)
    await page.getByRole('tab', { name: /AI Copilot/i }).click();
    await page.locator('.chat-form input').fill('In 2 short sentences, get the quote for NSE:RELIANCE and tell me its regime.');
    const chatRespPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/chat') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /^Send$/i }).click();
    const chatResp = await chatRespPromise;
    expect(chatResp.status()).toBe(200);

    // Wait for assistant reply message to persist in DOM
    await expect(page.locator('.chat-feed')).toContainText(/RELIANCE/i, { timeout: 60_000 });
    await page.reload();
    await page.getByRole('tab', { name: /AI Copilot/i }).click();
    await expect(page.locator('.session-list')).toContainText(/RELIANCE/i);

    // Scenario C: Breakout / Opportunity Scanner
    await page.getByRole('tab', { name: /Scanner/i }).click();
    const scanPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/scan'));
    await page.getByRole('button', { name: /Scan Market/i }).click();
    expect((await scanPromise).status()).toBe(200);

    // Scenario D & Learning / Research / Time Machine
    await page.getByRole('tab', { name: /Research Lab/i }).click();
    const hypPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/research/experiments'));
    await page.getByRole('button', { name: /Propose & Test Hypothesis/i }).click();
    expect((await hypPromise).status()).toBe(200);

    const tmPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/time-machine'));
    await page.getByRole('button', { name: /Run Time Machine/i }).click();
    expect((await tmPromise).status()).toBe(200);
    await expect(page.locator('.ai-page')).toContainText(/Target-First %/i);

    // Scenario E: Learning Lifecycle (Event -> Mature -> Python Train -> Model Registry -> Persist across reload)
    const trainPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/learning/retrain'));
    await page.getByRole('tab', { name: /Learning Center/i }).click();
    await page.getByRole('button', { name: /Train Candidate Model/i }).click();
    const trainResp = await trainPromise;
    expect(trainResp.status()).toBe(200);
    const trainJson = await trainResp.json();
    expect(['AWAITING_APPROVAL', 'REJECTED']).toContain(trainJson.job.state);

    await page.getByRole('tab', { name: /Model Registry/i }).click();
    await expect(page.locator('.ai-table')).toContainText(/AscentAI-Breakout/i);

    // Scenario E (14-15): Restart backend container and verify learning history & model registry remain persisted in PostgreSQL
    execSync('docker compose restart server', { stdio: 'ignore' });
    await expect.poll(async () => {
      try {
        const r = await page.request.get('/api/v1/ascent-ai/status');
        return r.status();
      } catch {
        return 0;
      }
    }, { timeout: 30_000, intervals: [500] }).toBe(200);
    await page.reload();
    await page.getByRole('tab', { name: /Model Registry/i }).click();
    await expect(page.locator('.ai-table')).toContainText(/AscentAI-Breakout/i);
    await page.getByRole('tab', { name: /Learning Center/i }).click();
    await expect(page.locator('.ai-page')).toContainText(/events|Training Jobs/i);

    // Knowledge Base Upload + Hybrid RAG Search + Delete
    await page.getByRole('tab', { name: /Knowledge Base/i }).click();
    await page.getByPlaceholder(/ORB RVOL Execution/i).fill('Playwright Test Note');
    await page.getByPlaceholder(/Paste research notes/i).fill('Volatility contraction below 1.2% precedes directional expansion when RVOL exceeds 1.8.');
    const upPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/memory/documents') && r.request().method() === 'POST');
    await page.getByRole('button', { name: /Index Document/i }).click();
    expect((await upPromise).status()).toBe(201);

    await page.getByPlaceholder(/Search indexed trading/i).fill('volatility contraction directional expansion');
    await page.getByRole('button', { name: /^Search$/i }).click();
    await expect(page.locator('.ai-page')).toContainText(/Playwright Test Note/i);

    // Scenario F: Security invariants (API verification)
    const liveBlock = await page.request.patch('/api/v1/ascent-ai/settings', {
      headers: { Authorization: `Bearer ${token}`, 'X-Device-Id': DEVICE_ID },
      data: { liveExecutionEnabled: true }
    });
    expect(liveBlock.status()).toBe(403);

    const shellReject = await page.request.post('/api/v1/ascent-ai/tools/execute', {
      headers: { Authorization: `Bearer ${token}`, 'X-Device-Id': DEVICE_ID },
      data: { toolName: 'run_shell', args: { cmd: 'ls' } }
    });
    expect(shellReject.status()).toBe(403);

    // Kill switch activation in UI
    await page.getByRole('tab', { name: /Automation/i }).click();
    const ksPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/automation/kill-switch'));
    await page.getByRole('button', { name: /^Kill Switch$/i }).click();
    expect((await ksPromise).status()).toBe(200);

    // Scenario G: System Monitor + Responsive Mobile & Theme toggle check
    await page.getByRole('tab', { name: /System Monitor/i }).click();
    await expect(page.locator('.ai-page')).toContainText(/ONLINE/i);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('heading', { name: /AscentAI Local Intelligence/i })).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('ML Lab flow: open /overview/ml, select model, see blocked promote, start training run', async ({ page }) => {
    await page.goto('/overview/ml');
    await expect(page.getByRole('heading', { name: /^ML Lab$/i })).toBeVisible();
    await expect(page.locator('.ml-shell')).toContainText(/Live money locked/i);

    const rows = page.locator('.reg-table tbody tr');
    if ((await rows.count()) > 0) {
      await rows.first().click();
      const promoteBtn = page.getByRole('button', { name: /Promote to Champion/i });
      if (await promoteBtn.isVisible()) {
        await expect(promoteBtn).toBeDisabled();
      }
    }

    await page.getByRole('button', { name: /Start training run/i }).first().click();
    await expect(page.getByRole('heading', { name: /Training Run Configuration/i })).toBeVisible();
    const retrainPromise = page.waitForResponse(r => r.url().includes('/api/v1/ascent-ai/learning/retrain'));
    await page.locator('form button[type="submit"]').click();
    const resp = await retrainPromise;
    expect([200, 503]).toContain(resp.status());
  });
});

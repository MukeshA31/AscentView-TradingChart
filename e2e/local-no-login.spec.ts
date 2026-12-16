import { expect, test } from '@playwright/test';

test.describe('Local No-Login Development Mode', () => {
  test('opens protected workstation routes directly without interactive login when LOCAL_NO_LOGIN=true', async ({ page }) => {
    const modeResp = await page.request.get('/api/v1/auth/mode');
    expect(modeResp.status()).toBe(200);
    const modeJson = await modeResp.json();
    test.skip(!modeJson.localNoLogin, 'Skipped because requireLogin is enforced');

    const consoleErrors: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // 1. /chart loads authenticated automatically (Admin + Elite, no Sign In prompt)
    await page.goto('/chart');
    await expect(page.getByRole('button', { name: 'Admin' })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.guest-auth-btn')).toHaveCount(0);

    // 2. /overview/strategy loads directly
    await page.goto('/overview/strategy');
    await expect(page).toHaveURL(/\/overview\/strategy/);
    await expect(page.locator('av-auth-modal .modal-card')).toHaveCount(0);

    // 3. /ai-agent loads directly
    await page.goto('/ai-agent');
    await expect(page.getByRole('heading', { name: /AscentAI Local Intelligence/i })).toBeVisible({ timeout: 15_000 });

    // 4. /admin loads directly
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/admin/);
    await expect(page.locator('av-auth-modal .modal-card')).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
  });
});

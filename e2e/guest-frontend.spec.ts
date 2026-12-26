import { expect, test } from '@playwright/test';

test('guest chart loads candles through the frontend origin and opens the sign-in form', async ({ page }) => {
  const candles = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/v1/market/candles'
  );
  await page.goto('/');
  await expect(page).toHaveURL(/\/chart$/);
  const response = await candles;
  expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin);
  expect(response.ok()).toBe(true);
  expect((await response.json()).candles.length).toBeGreaterThan(0);
  await expect(page.locator('app-chart-container canvas').first()).toBeVisible();

  await page.locator('app-top-header .guest-auth-btn').click();
  const dialog = page.getByRole('dialog', { name: 'AscentView Authentication' });
  await expect(dialog.getByRole('heading')).toHaveText('Sign in to AscentView');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog.getByRole('heading')).toHaveText('Create your account');
  await dialog.locator('[name=fullName]').fill('Browser Test');
  await dialog.locator('[name=email]').fill('browser@example.test');
  await dialog.locator('[name=password]').fill('Different1');
  await dialog.locator('[name=confirmPassword]').fill('Different2');
  await dialog.locator('button[type=submit]').click();
  await expect(dialog.getByRole('alert')).toHaveText('Passwords do not match.');

  await page.goto('/settings');
  await expect(page).toHaveURL(/\/chart$/);
  await expect(dialog.getByRole('heading')).toHaveText('Sign in to AscentView');
});

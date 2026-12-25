import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { name: 'Small mobile', width: 320, height: 568 },
  { name: 'iPhone SE', width: 375, height: 667 },
  { name: 'iPhone 14', width: 390, height: 844 },
  { name: 'iPhone 15 Pro Max', width: 430, height: 932 },
  { name: 'Android mobile', width: 360, height: 800 },
  { name: 'Mobile landscape', width: 844, height: 390 },
  { name: 'iPad', width: 768, height: 1024 },
  { name: 'Tablet landscape', width: 1024, height: 768 },
  { name: 'Laptop', width: 1366, height: 768 },
  { name: 'Desktop', width: 1920, height: 1080 },
  { name: 'QHD', width: 2560, height: 1440 },
  { name: '4K', width: 3840, height: 2160 }
];

test.describe('AscentView Responsive Chart & X-Axis Visibility', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.name} (${vp.width}x${vp.height}): X-axis & Y-axis fit inside viewport with 0 overflow`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on('console', msg => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', err => consoleErrors.push(err.message));

      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('http://localhost:4200/chart', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('app-chart-container canvas', { timeout: 15_000 });
      await page.waitForTimeout(600);

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const canvas = document.querySelector('app-chart-container canvas') as HTMLCanvasElement | null;
        const rect = canvas?.getBoundingClientRect();
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: doc.scrollWidth,
          scrollHeight: doc.scrollHeight,
          canvasTop: rect?.top ?? -1,
          canvasBottom: rect?.bottom ?? -1,
          canvasWidth: rect?.width ?? 0,
          canvasHeight: rect?.height ?? 0
        };
      });

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
      expect(metrics.canvasWidth).toBeGreaterThan(100);
      expect(metrics.canvasHeight).toBeGreaterThan(100);
      // Critical: bottom of chart canvas (which renders the X-axis) must be inside the visible viewport!
      expect(metrics.canvasBottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
      expect(consoleErrors.filter(e => !e.includes('favicon') && !e.includes('401 (Unauthorized)'))).toEqual([]);
    });
  }

  test('Mobile (375x667): Logo stays fixed while header scrolls & Timeframe dropdown works unclipped', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('http://localhost:4200/chart', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('app-top-header .brand', { timeout: 15_000 });

    const brand = page.locator('app-top-header .brand');
    const beforeRect = await brand.boundingBox();
    expect(beforeRect).not.toBeNull();

    // Scroll .header-scroll horizontally
    await page.evaluate(() => {
      const scroller = document.querySelector('app-top-header .header-scroll') as HTMLElement | null;
      if (scroller) scroller.scrollLeft = 180;
    });

    const afterRect = await brand.boundingBox();
    expect(afterRect!.x).toBe(beforeRect!.x);

    // Open Timeframe dropdown, test search & selection
    const trigger = page.locator('app-top-header .tf-trigger');
    await trigger.click();
    const menu = page.locator('app-top-header .tf-menu');
    await expect(menu).toBeVisible();
    const menuBox = await menu.boundingBox();
    expect(menuBox!.x).toBeGreaterThanOrEqual(0);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(375);

    // Select 1h and verify trigger updates
    await menu.getByRole('button', { name: '1h', exact: true }).click();
    await expect(menu).toBeHidden();
    await expect(trigger).toContainText('1h');
  });
});

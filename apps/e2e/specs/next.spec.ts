import { expect, test } from './helpers';

const BASE = 'http://127.0.0.1:4402';

test.describe('Next.js App Router', () => {
  test('server markup is a declarative shadow root before any script', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(BASE);
    const counter = page.locator('my-counter');
    await expect(counter.getByRole('heading', { name: 'Server' })).toBeVisible();
    await expect(counter.locator('output')).toHaveText('0');
    await context.close();
  });

  test('hydration adopts the server nodes and the counter works', async ({ page }) => {
    await page.goto(BASE);
    const counter = page.locator('my-counter');
    await expect(counter.getByRole('heading', { name: 'Server' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!customElements.get('my-counter'))).toBe(true);
    await counter.getByRole('button', { name: 'Add' }).click();
    await expect(counter.locator('output')).toHaveText('2');
  });

  test('client navigation inserts the second page and back again', async ({ page }) => {
    await page.goto(BASE);
    await expect.poll(() => page.evaluate(() => !!customElements.get('my-counter'))).toBe(true);
    await page.getByRole('link', { name: 'Client navigation to a second page' }).click();
    await expect(page).toHaveURL(`${BASE}/second`);
    const counter = page.locator('my-counter');
    await expect(counter.getByRole('heading', { name: 'Second page' })).toBeVisible();
    await counter.getByRole('button', { name: 'Add' }).click();
    await expect(counter.locator('output')).toHaveText('5');
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(`${BASE}/`);
    await page.locator('my-counter').getByRole('button', { name: 'Add' }).click();
    await expect(page.locator('my-counter').locator('output')).toHaveText('2');
  });
});

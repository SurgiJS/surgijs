import { expect, test } from './helpers';

const BASE = 'http://127.0.0.1:4401';

test.describe('Astro', () => {
  test('server markup is styled and readable without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(BASE);
    const counter = page.locator('my-counter').first();
    await expect(counter.getByRole('heading', { name: 'Loaded' })).toBeVisible();
    await expect(counter.locator('output')).toHaveText('0');
    await expect(counter.locator('em')).toHaveText('Slotted text');
    await expect(page.locator('my-badge')).toContainText('Children stay');
    expect(await counter.evaluate((el) => getComputedStyle(el).display)).toBe('block');
    await context.close();
  });

  test('client:load hydrates in place and reads attributes by type', async ({ page }) => {
    await page.goto(BASE);
    const counter = page.locator('my-counter').first();
    await expect(counter.getByText('Limit: 10')).toBeVisible();
    const card = await counter.locator('.card').elementHandle();
    await counter.getByRole('button', { name: 'Add' }).click();
    await expect(counter.locator('output')).toHaveText('2');
    expect(await card!.evaluate((el) => el.isConnected)).toBe(true);
    await expect(counter.locator('small')).toHaveText('Footer slot');
  });

  test('client:visible hydrates after scrolling to the island', async ({ page }) => {
    await page.goto(BASE);
    const counter = page.locator('my-counter[title="Visible"]');
    expect(await counter.evaluate((el) => !!(el as HTMLElement & { shadowRoot: ShadowRoot }).shadowRoot?.querySelector('button'))).toBe(true);
    await counter.scrollIntoViewIfNeeded();
    await counter.getByRole('button', { name: 'Add' }).click();
    await expect(counter.locator('output')).toHaveText('5');
  });

  test('client:only renders in the browser', async ({ page }) => {
    await page.goto(BASE);
    const counter = page.locator('my-counter[title="Client only"]');
    await expect(counter.getByRole('heading', { name: 'Client only' })).toBeVisible();
    await counter.getByRole('button', { name: 'Add' }).click();
    await expect(counter.locator('output')).toHaveText('1');
  });

  test('a light DOM component keeps its children', async ({ page }) => {
    await page.goto(BASE);
    await expect(page.locator('my-badge')).toHaveText('Children stay');
    expect(await page.locator('my-badge').evaluate((el) => el.shadowRoot)).toBeNull();
  });

  test('a package built for the DOM hydrates in the browser', async ({ page }) => {
    await page.goto(BASE);
    const button = page.getByRole('button', { name: 'Save' });
    await expect(button).toBeVisible();
    expect(await page.evaluate(() => !!customElements.get('s-button'))).toBe(true);
  });

  test('view transitions swap pages and their islands keep working', async ({ page }) => {
    await page.goto(BASE);
    await page.getByRole('link', { name: 'About (view transition)' }).click();
    await expect(page).toHaveURL(`${BASE}/about`);
    const counter = page.locator('my-counter');
    await expect(counter.getByRole('heading', { name: 'After navigation' })).toBeVisible();
    await counter.getByRole('button', { name: 'Add' }).click();
    await expect(counter.locator('output')).toHaveText('1');
    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(`${BASE}/`);
    const first = page.locator('my-counter').first();
    await first.getByRole('button', { name: 'Add' }).click();
    await expect(first.locator('output')).toHaveText('2');
  });
});

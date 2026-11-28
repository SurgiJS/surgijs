import { expect, test } from './helpers';

const URL = 'http://127.0.0.1:4404/';

test('Angular binds s-button inputs through the directive and reads the store through fromStore', async ({ page }) => {
  await page.goto(URL);
  const add = page.locator('#add');
  await expect(add.getByRole('button', { name: 'Add' })).toBeVisible();
  await add.click();
  await add.click();
  await expect(page.locator('#local')).toHaveText('local 2');
  await expect(page.locator('#store')).toHaveText('store 2');

  const busy = page.locator('#busy');
  await expect(busy.getByRole('button')).not.toHaveAttribute('aria-busy', 'true');
  await busy.click();
  await expect(busy.getByRole('button')).toHaveAttribute('aria-busy', 'true');
  expect(await busy.evaluate((el) => (el as HTMLElement & { loading: boolean }).loading)).toBe(true);
});

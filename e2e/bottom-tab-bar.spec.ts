import { expect, test } from '@playwright/test';

// #453: on a phone the Day log, Ledger, Asset portfolio and Reports are bottom tabs and the rest open from More.
test.use({ viewport: { width: 360, height: 740 } });

test('the bottom tab bar shows four pages and More, and marks the current page', async ({
  page,
}) => {
  await page.goto('/ledger');
  const bar = page
    .getByRole('navigation', { name: 'Main menu' })
    .and(page.locator('[data-slot="bottom-tab-bar"]'));
  await expect(bar.getByRole('link')).toHaveText([
    'Day log',
    'Ledger',
    'Asset portfolio',
    'Reports',
  ]);
  await expect(bar.getByRole('link', { name: 'Ledger' })).toHaveAttribute('aria-current', 'page');

  await bar.getByRole('button', { name: 'More' }).click();
  const menu = page.getByRole('dialog').getByRole('navigation', { name: 'Main menu' });
  for (const name of ['Goals', 'Dashboard', 'Level', 'Settings']) {
    await expect(menu.getByRole('link', { name })).toBeVisible();
  }
});

import { expect, test } from '@playwright/test';

// #608 On a phone the reason for a refused save is on screen without scrolling, and the bar with Cancel and Save ends at
// the edge of the sheet, so no form field shows below it. Nothing is saved: the split is refused before it is sent.
test.use({ viewport: { width: 390, height: 844 } });

test('a refused split save shows its reason in the entry sheet', async ({ page }) => {
  await page.goto('/ledger?tab=entries');
  await page.getByRole('button', { name: 'Add entry' }).click();
  const sheet = page.getByRole('dialog', { name: 'New entry' });
  await sheet.getByLabel('Amount (KRW)').fill('10000');
  await sheet.getByRole('button', { name: 'Split this payment' }).click();
  await sheet.getByLabel('Part 1 amount').fill('6000');
  await sheet.getByLabel('Part 2 amount').fill('3000');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.getByRole('alert')).not.toBeEmpty();
  await expect(sheet.getByRole('alert')).toBeInViewport({ ratio: 1 });

  const bar = sheet.locator('[data-slot="dialog-footer"]');
  const bottom = async (target: typeof bar) => {
    const box = await target.boundingBox();
    return box ? Math.round(box.y + box.height) : undefined;
  };
  await expect
    .poll(async () => ((await bottom(sheet)) ?? 0) - ((await bottom(bar)) ?? 0))
    .toBeLessThanOrEqual(1);
});

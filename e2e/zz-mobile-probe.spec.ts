import { expect, test } from '@playwright/test';

// Temporary probe (project-standards#1314), never merged: opens every menu page at 375x812 on a touch screen and
// reports what sticks out sideways, plus number inputs without inputmode, so the app-owned causes can be listed from one CI run.
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

test('phone-width probe over every menu page', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const hrefs = await page.evaluate(() =>
    [...new Set([...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href') as string))].filter(
      (h) => !h.startsWith('/api'),
    ),
  );
  const paths = ['/', ...hrefs.filter((h) => h !== '/')];
  const report: string[] = [];
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const result = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll<HTMLElement>('body *')]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.right > width + 1)
        .slice(0, 6)
        .map(({ el, r }) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).slice(0, 3).join('.') : ''} right=${Math.round(r.right)} text="${(el.textContent ?? '').trim().slice(0, 30)}"`);
      const numbers = [...document.querySelectorAll('input')]
        .filter((i) => (i.type === 'number' || i.type === 'text') && !i.getAttribute('inputmode') && /amount|count|weight|price|kg|reps|minutes|hours|score|year/i.test(`${i.name} ${i.id} ${i.getAttribute('aria-label') ?? ''} ${i.placeholder}`))
        .map((i) => `${i.type}:${i.name || i.id || i.getAttribute('aria-label')}`);
      return { scroll: document.documentElement.scrollWidth, width, wide, numbers };
    });
    report.push(`PROBE ${path} scroll=${result.scroll}/${result.width}${result.scroll > result.width ? ' OVERFLOW' : ''} ${result.wide.join(' | ')} ${result.numbers.length ? 'NOINPUTMODE ' + result.numbers.join(',') : ''}`);
  }
  console.log(report.join('\n'));
  expect.soft(report.filter((line) => line.includes('OVERFLOW')), report.join('\n')).toEqual([]);
});

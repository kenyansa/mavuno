import { todayInKenya } from '@mavuno/shared';
import { expect, test } from '@playwright/test';
import { newPhone, signUp } from './helpers.ts';

test('the header stays on one line, on the smallest phones too', async ({ page }) => {
  const fits = async () => {
    for (const language of ['Kiswahili', 'English']) {
      await page.getByRole('button', { name: language }).click();
      for (const width of [320, 360, 393, 640, 1000]) {
        await page.setViewportSize({ width, height: 700 });
        const { margin, lines } = await page.evaluate(() => {
          const links = [...document.querySelectorAll('header a')];
          const text = document.createRange();
          text.selectNodeContents(links.at(-1) ?? document.body);
          return { margin: document.documentElement.clientWidth - text.getBoundingClientRect().right, lines: text.getClientRects().length };
        });
        expect(lines, `${language}, ${width} wide`).toBe(1);
        // The same margin as the rest of the page.
        expect(margin, `${language}, ${width} wide`).toBeGreaterThanOrEqual(15);
        const logo = await page.locator('header img').boundingBox();
        // As wide as its height asks for: not squeezed.
        expect((logo?.width ?? 0) / (logo?.height ?? 1)).toBeCloseTo(4.15, 1);
      }
    }
  };
  await page.goto('/');
  await fits();
  await signUp(page, newPhone());
  await fits();
});

test('on a wide screen the header reaches both edges, and the footer is in the middle', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/');
  const logo = await page.locator('header img').boundingBox();
  const last = await page.locator('header a').last().boundingBox();
  expect(logo?.x).toBe(32);
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBe(1920 - 32);
  const copyright = page.getByRole('contentinfo').getByText(`© ${todayInKenya().slice(0, 4)} Mavuno`);
  const box = await copyright.boundingBox();
  expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - 960)).toBeLessThan(2);
});

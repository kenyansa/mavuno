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

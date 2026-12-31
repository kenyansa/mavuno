import { expect, test } from '@playwright/test';
import { addHarvest, WARDS } from '../apps/api/test/harvests.ts';
import { choosePlace, expectAccessible, inDatabase } from './helpers.ts';

test('a visitor finds green maize, but none from too far away', async ({ page }) => {
  const greenMaize = { product: 'maize-green', unit: 'sack', quantity: 50, priceCents: 200_000, grams: 60_000, trust: 'verified' } as const;
  const [near, far] = await inDatabase(async (database) => [
    await addHarvest(database, { ...greenMaize, wardId: WARDS.tulimani }),
    await addHarvest(database, { ...greenMaize, wardId: WARDS.busia }), // 347 km, and the limit is 300
  ]);

  await page.goto('/');
  await page.getByRole('main').getByRole('link', { name: 'Find produce' }).click();
  await expect(page.getByRole('heading', { name: 'Find produce' })).toBeVisible();
  // Going on without an answer says what is missing.
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText('Choose one.')).toBeVisible();
  await page.getByLabel('What do you need?').selectOption('Maize, dry');
  await expect(page.getByLabel('Unit')).toBeVisible();
  await expect(page.getByText(/you will see only farmers who sell by it/)).toBeHidden();
  await page.getByLabel('What do you need?').selectOption('Maize, green');
  await page.getByLabel('Unit').selectOption('Sack');
  await expect(page.getByText(/you will see only farmers who sell by it/)).toBeVisible();
  await page.getByLabel(/How much/).fill('10');
  await choosePlace(page, 'Nairobi', 'Starehe', 'Nairobi Central');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Search' }).click();

  await expect(page.getByRole('heading', { name: 'Maize, green for Nairobi Central, Nairobi' })).toBeVisible();
  await expect(page.getByText('You need 10 × Sack.')).toBeVisible();
  const result = (id: string) => page.locator(`a[href*="/listings/${id}"]`);
  await expect(result(near.id)).toBeVisible();
  await expect(result(far.id)).toHaveCount(0);
  await expect(page.getByText('73 km away · Makueni').first()).toBeVisible();
  await expect(page.getByText('KES 33.33 a kg').first()).toBeVisible();
  await expect(page.getByText('Has all you need').first()).toBeVisible();
  await expectAccessible(page);

  await result(near.id).click();
  await expect(page.getByText('40 × Sack. More may open')).toBeVisible();
  await expect(page.getByText(/exact place after you pay a deposit/)).toBeVisible();
  await expectAccessible(page);

  // A link to the other one still opens, and says why it is no use.
  await page.goto(`/listings/${far.id}?wardId=${WARDS.nairobi}`);
  await expect(page.getByText(/too far from the place you chose/)).toBeVisible();

  // Changing a search keeps what was asked.
  await page.goBack();
  await page.goBack();
  await page.getByRole('link', { name: 'Change the search' }).click();
  await expect(page.getByLabel(/How much/)).toHaveValue('10');
  await expect(page.getByLabel('Ward', { exact: true })).toHaveValue(String(WARDS.nairobi));
});

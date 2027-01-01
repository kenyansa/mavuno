import { expect, test } from '@playwright/test';
import type { Pool } from 'pg';
import { addHarvest, WARDS } from '../apps/api/test/harvests.ts';
import { addDays, mondayOf, todayInKenya } from '../packages/shared/src/dates.ts';
import { choosePlace, expectAccessible, inDatabase, usePlainMap } from './helpers.ts';

/** Takes back what an earlier run on this server listed for the same day, so that a test can be repeated. */
const clearDay = (database: Pool, product: string, day: string) =>
  database.query(
    `UPDATE listings SET status = 'withdrawn' WHERE status = 'active' AND harvest_from = $2
     AND product_id = (SELECT id FROM products WHERE slug = $1)`, [product, day]);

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

test('a buyer who needs 100 sacks gets a group of farmers', async ({ page }) => {
  const beans = { product: 'beans', variety: 'Rosecoco', unit: 'sack_90kg', quantity: 50, priceCents: 900_000, grams: 90_000 } as const;
  const day = (days: number) => addDays(todayInKenya(), days);
  const { rows } = await inDatabase(async (database) => {
    // The other size of screen runs this too, in the same database. Each looks for days of its own, and
    // later ones than those of the sample harvests.
    const from = test.info().project.name === 'phone' ? 90 : 120;
    await clearDay(database, 'beans', day(from));
    for (const wardId of [WARDS.tulimani, WARDS.mbooni, WARDS.kithungo]) {
      await addHarvest(database, { ...beans, wardId, from, lastPickup: from + 10 });
    }
    return database.query<{ product: number; unit: number; day: string }>(
      `SELECT p.id AS product, u.id AS unit, $1::text AS day
       FROM products p JOIN units u ON u.product_id = p.id AND u.code = 'sack_90kg' WHERE p.slug = 'beans'`, [day(from + 5)]);
  });
  const [asked] = rows;
  await page.goto(
    `/search/results?productId=${asked?.product}&unitId=${asked?.unit}&quantity=100&from=${asked?.day}&to=${asked?.day}&wardId=${WARDS.nairobi}`,
  );
  const group = page.getByRole('region', { name: '3 farmers near each other' });
  await expect(group.getByText('Together they have the 100 × 90 kg sack you need.')).toBeVisible();
  await expect(group.getByRole('listitem')).toHaveText([/Tulimani.*40 × 90 kg sack/, /Mbooni.*40 × 90 kg sack/, /Kithungo.*20 × 90 kg sack/]);
  await expect(group.getByText('KES 900,000')).toBeVisible();
  await expect(group.getByText(/^You can collect all of it on/)).toBeVisible();

  await usePlainMap(page);
  await page.getByRole('button', { name: 'Show on a map' }).click();
  // One for each ward, and one for where it should go.
  await expect(page.locator('.spot')).toHaveCount(4);
  await page.locator('.spot-here').hover();
  await expect(page.getByText('Nairobi Central: where it should go')).toBeVisible();
  await expectAccessible(page);
});

test('the harvest map shows a county once five farmers have listed', async ({ page }) => {
  // A Wednesday, in a week of its own for each size of screen.
  const monday = addDays(mondayOf(todayInKenya()), test.info().project.name === 'phone' ? 21 : 35);
  const from = (Date.parse(monday) - Date.parse(todayInKenya())) / 86_400_000 + 2;
  await inDatabase(async (database) => {
    const matoke = { product: 'matoke', unit: 'kg', grams: 1000, quantity: 2500, priceCents: 4000, from, lastPickup: from + 9 } as const;
    await clearDay(database, 'matoke', addDays(monday, 2));
    for (let count = 0; count < 5; count++) await addHarvest(database, { ...matoke, wardId: WARDS.kisumu });
    // Too few to be shown.
    await addHarvest(database, { ...matoke, wardId: WARDS.mombasa });
  });
  await usePlainMap(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'See what will be harvested, where and when' }).click();
  await page.getByLabel('Product').selectOption('Matoke');
  await page.getByLabel('Week of').selectOption(monday);
  // Five farmers with 80% of 2.5 tonnes each.
  await expect(page.getByRole('row', { name: 'Kisumu 10 t 5' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Mombasa/ })).toHaveCount(0);
  await expect(page.locator('.spot')).toHaveCount(1);
  await page.locator('.spot').click();
  await expect(page.getByText('Kisumu: 10 t from 5 farmers')).toBeVisible();
  await expectAccessible(page);
  // The choice is in the address, so a link shows the same.
  await page.reload();
  await expect(page.getByLabel('Week of')).toHaveValue(monday);
});

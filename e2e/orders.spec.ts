import { expect, test, type Page } from '@playwright/test';
import { addHarvest, WARDS } from '../apps/api/test/harvests.ts';
import { addDays, todayInKenya } from '../packages/shared/src/dates.ts';
import { choosePlace, expectAccessible, inDatabase, newPhone, nextCode, signUp } from './helpers.ts';

/** A signed-in farmer with a harvest that can be ordered. */
async function farmerWithHarvest(page: Page) {
  const phone = newPhone();
  await signUp(page, phone);
  const listing = await inDatabase(async (database) => {
    const { rows } = await database.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [`+254${phone.slice(1)}`]);
    return addHarvest(database, {
      product: 'mangoes', variety: 'Apple', unit: 'crate', grams: 20_000, quantity: 20, priceCents: 120_000,
      wardId: WARDS.tulimani, farmerId: rows[0]?.id ?? '',
    });
  });
  return { phone, listing };
}

/** Signs up on the way to somewhere else, and ends up there. */
async function signUpAsBuyer(page: Page, phone: string) {
  await page.getByLabel('Phone number').fill(phone);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('Code of 6 digits').fill(await nextCode(phone));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Buy produce').check();
  await page.getByLabel('Your name', { exact: true }).fill('Otieno Mfano');
  await choosePlace(page, 'Nairobi', 'Starehe', 'Nairobi Central');
  await page.getByRole('checkbox', { name: /I accept the/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
}

test('a buyer orders, and the farmer accepts', async ({ page, browser }) => {
  // Two people sign up in it.
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { listing } = await farmerWithHarvest(farmer);

  await page.goto(`/listings/${listing.id}?wardId=${WARDS.nairobi}`);
  await page.getByLabel(/^How many/).fill('17');
  await page.getByRole('button', { name: 'Order this' }).click();
  await expect(page.getByText('Enter a whole number, up to 16.')).toBeVisible();
  await page.getByLabel(/^How many/).fill('10');
  await page.getByRole('button', { name: 'Order this' }).click();
  await signUpAsBuyer(page, newPhone());

  // Back at the order, with nothing lost.
  await expect(page.getByRole('heading', { name: 'Your order' })).toBeVisible();
  await expect(page.getByText('10 ×')).toBeVisible();
  // KES 12,000 of mangoes: 10% and 3%.
  await expect(page.getByText('KES 1,560')).toBeVisible();
  await expect(page.getByText('KES 10,800')).toBeVisible();
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText(/^Choose a day between/)).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 8));
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText('Waiting for the farmers')).toBeVisible();
  const reference = (await page.getByRole('heading', { level: 1 }).textContent()) ?? '';
  expect(reference).toMatch(/^MV-/);
  await expectAccessible(page);

  await farmer.goto('/account');
  await farmer.getByRole('link', { name: 'My bookings' }).click();
  await expect(farmer.getByText(`Order ${reference}: 10 ×`)).toBeVisible();
  await expect(farmer.getByText('Otieno')).toHaveCount(0);
  await expectAccessible(farmer);
  await farmer.getByRole('button', { name: 'Accept' }).click();
  await expect(farmer.getByText(/^We hold this for the buyer, who pays the deposit by/)).toBeVisible();

  // The buyer's page looks again by itself.
  await expect(page.getByText('Ready to pay')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^Pay KES 1,560 by/)).toBeVisible();
  await page.goto('/orders');
  await expect(page.getByRole('link', { name: `${reference}: Mangoes` })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: `${reference}: Mangoes` }).click();
  await page.getByRole('button', { name: 'Cancel this order' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText('Ended', { exact: true })).toBeVisible();
  await farmer.context().close();
});

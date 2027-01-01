import { expect, test } from '@playwright/test';
import { WARDS } from '../apps/api/test/harvests.ts';
import { addDays, todayInKenya } from '../packages/shared/src/dates.ts';
import { expectAccessible, farmerWithHarvest, inDatabase, newPhone, signInAsAdmin, signUpAsBuyer } from './helpers.ts';

test('a buyer reports bad produce, the farmer answers, and support shares out the deposit', async ({ page, browser }) => {
  // Three people sign in.
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { listing } = await farmerWithHarvest(farmer);
  await page.goto(`/listings/${listing.id}?wardId=${WARDS.nairobi}`);
  await page.getByLabel(/^How many/).fill('10');
  await page.getByRole('button', { name: 'Order this' }).click();
  await signUpAsBuyer(page, newPhone());
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 8));
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText('Waiting for the farmers')).toBeVisible();
  const reference = (await page.getByRole('heading', { level: 1 }).textContent()) ?? '';
  await farmer.goto('/bookings');
  await farmer.getByRole('button', { name: 'Accept' }).click();
  await page.getByRole('button', { name: /^Pay KES/ }).click({ timeout: 20_000 });
  await expect(page.getByText('Your code for the farmer')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Report a problem' })).toHaveCount(0);
  await inDatabase((database) => database.query(`UPDATE lots SET pickup_at = now() - interval '1 hour' WHERE listing_id = $1`, [listing.id]));

  await page.reload();
  await page.getByRole('link', { name: 'Report a problem' }).click();
  await page.getByRole('button', { name: 'Send the report' }).click();
  await expect(page.getByText('Choose one.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('The produce is not as described').check();
  await page.getByLabel('What happened?').fill('Three crates were rotten at the bottom.');
  await page.getByRole('button', { name: 'Send the report' }).click();
  await expect(page.getByText('Waiting for the other side')).toBeVisible();
  const picture = await page.screenshot({ clip: { x: 0, y: 0, width: 200, height: 200 } });
  await page.getByLabel('Add a photo').setInputFiles({ name: 'crate.png', mimeType: 'image/png', buffer: picture });
  await expect(page.getByRole('img', { name: 'Photo 1' })).toBeVisible();
  await expectAccessible(page);

  await farmer.reload();
  await expect(farmer.getByText('Being looked at by Mavuno')).toBeVisible();
  await farmer.getByRole('link', { name: 'See the problem' }).click();
  await expect(farmer.getByText('Three crates were rotten at the bottom.')).toBeVisible();
  await farmer.getByLabel('Your side of the story').fill('They were fine when I packed them.');
  await farmer.getByRole('button', { name: 'Send my answer' }).click();
  await expect(farmer.getByText('Waiting for our decision')).toBeVisible();

  const office = await (await browser.newContext()).newPage();
  await signInAsAdmin(office);
  await office.getByRole('link', { name: 'Disputes' }).click();
  await expectAccessible(office);
  await office.getByRole('link', { name: reference }).click();
  await expect(office.getByText('They were fine when I packed them.')).toBeVisible();
  await expect(office.getByText(/Otieno|Wanjiru/)).toHaveCount(0);
  await office.getByLabel('Both: I share it out').check();
  await office.getByLabel('For the farmer, in shillings').fill('1200');
  await office.getByLabel('Why?').fill('The photo shows three bad crates of ten.');
  await office.getByRole('button', { name: 'Save the decision' }).click();
  await expect(office.getByText('Enter whole shillings, less than the deposit.')).toBeVisible();
  await office.getByLabel('For the farmer, in shillings').fill('900');
  // KES 1,200 deposit and 360 fee: a quarter of each goes back.
  await expect(office.getByText('The farmer gets KES 900. The buyer gets back KES 390.')).toBeVisible();
  await expect(office.getByText('Enter whole shillings, less than the deposit.')).toHaveCount(0);
  await expectAccessible(office);
  await office.getByRole('button', { name: 'Save the decision' }).click();
  await expect(office.getByText('Decided', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText('The photo shows three bad crates of ten.')).toBeVisible();
  await page.getByRole('button', { name: 'I do not agree' }).click();
  await expect(page.getByLabel('Why should we look again?')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Accept the decision' }).click();
  await expect(page.getByRole('button', { name: 'Accept the decision' })).toHaveCount(0);
  await farmer.reload();
  await farmer.getByRole('button', { name: 'Accept the decision' }).click();
  await expect(farmer.getByText('Settled', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to the order' }).click();
  await expect(page.getByText('Settled by Mavuno')).toBeVisible({ timeout: 15_000 });
  await farmer.context().close();
  await office.context().close();
});
